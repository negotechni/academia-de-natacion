-- Migration 0012: Transactional RPCs for Client Invitations, Registration Requests,
-- Client Bookings/Waitlist, Timezone-Aware Cancellations, and Enhanced Time-Mode Attendance.

-- 1. Public safe academy lookup for /solicitar/[slug] (zero private data exposed)
CREATE OR REPLACE FUNCTION public.get_public_academy_by_slug(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', a.id,
    'name', a.name,
    'slug', a.slug,
    'timezone', a.timezone,
    'cancellation_notice_hours', COALESCE(s.cancellation_notice_hours, 24),
    'cancellation_policy_notes', s.cancellation_policy_notes,
    'swimming_levels', COALESCE(s.swimming_levels, '[]'::jsonb)
  )
  FROM public.academies a
  LEFT JOIN public.academy_settings s ON s.academy_id = a.id
  WHERE lower(a.slug) = lower(trim(p_slug))
    AND a.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_academy_by_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_academy_by_slug(text) TO anon, authenticated;

-- 2. Public registration request submission (never auto-links to any student; stays pending)
CREATE OR REPLACE FUNCTION public.submit_client_registration_request(
  p_academy_slug text,
  p_applicant_name text,
  p_applicant_email text,
  p_applicant_phone text DEFAULT NULL,
  p_is_guardian boolean DEFAULT false,
  p_relationship text DEFAULT 'Titular',
  p_student_name text DEFAULT NULL,
  p_student_birth_date date DEFAULT NULL,
  p_requested_level_code text DEFAULT 'principiante',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_clean_email text;
  v_req_id uuid;
BEGIN
  SELECT id INTO v_academy_id
  FROM public.academies
  WHERE lower(slug) = lower(trim(p_academy_slug)) AND status = 'active'
  LIMIT 1;

  IF v_academy_id IS NULL THEN
    RAISE EXCEPTION 'Academia no encontrada o no disponible para registro.';
  END IF;

  v_clean_email := lower(trim(COALESCE(p_applicant_email, '')));
  IF v_clean_email = '' OR position('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Ingresa un correo electrónico válido.';
  END IF;
  IF length(trim(COALESCE(p_applicant_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Ingresa tu nombre completo.';
  END IF;

  INSERT INTO public.client_registration_requests (
    academy_id, profile_id, applicant_name, applicant_email, applicant_phone,
    is_guardian, relationship, student_name, student_birth_date, requested_level_code, notes, status
  )
  VALUES (
    v_academy_id,
    auth.uid(),
    trim(p_applicant_name),
    v_clean_email,
    NULLIF(trim(COALESCE(p_applicant_phone, '')), ''),
    COALESCE(p_is_guardian, false),
    COALESCE(NULLIF(trim(p_relationship), ''), CASE WHEN p_is_guardian THEN 'Madre / Padre' ELSE 'Titular' END),
    COALESCE(NULLIF(trim(COALESCE(p_student_name, '')), ''), trim(p_applicant_name)),
    p_student_birth_date,
    COALESCE(NULLIF(trim(COALESCE(p_requested_level_code, '')), ''), 'principiante'),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pending'
  )
  RETURNING id INTO v_req_id;

  RETURN jsonb_build_object('request_id', v_req_id, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.submit_client_registration_request(text, text, text, text, boolean, text, text, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_client_registration_request(text, text, text, text, boolean, text, text, date, text, text) TO anon, authenticated;

-- 3. Staff creates single-use expiring client invitation (admin never touches client password)
CREATE OR REPLACE FUNCTION public.create_client_invitation(
  p_email text,
  p_full_name text,
  p_relationship text,
  p_student_ids uuid[],
  p_expires_hours integer DEFAULT 72
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_clean_email text;
  v_raw_token text;
  v_token_hash text;
  v_valid_count integer;
  v_inv_id uuid;
  v_expires timestamptz;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'Solo administración o recepción de la academia puede enviar invitaciones a clientes.';
  END IF;

  v_clean_email := lower(trim(COALESCE(p_email, '')));
  IF v_clean_email = '' OR position('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Correo electrónico inválido.';
  END IF;

  IF p_student_ids IS NULL OR array_length(p_student_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Debes seleccionar al menos una ficha de alumno para vincular.';
  END IF;

  SELECT count(*) INTO v_valid_count
  FROM public.students
  WHERE id = ANY(p_student_ids) AND academy_id = v_academy_id;

  IF v_valid_count <> array_length(p_student_ids, 1) THEN
    RAISE EXCEPTION 'Uno o más alumnos seleccionados no pertenecen a esta academia.';
  END IF;

  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');
  v_expires := now() + make_interval(hours => GREATEST(1, LEAST(COALESCE(p_expires_hours, 72), 336)));

  INSERT INTO public.client_invitations (
    academy_id, email, full_name, relationship, student_ids,
    token_hash, status, expires_at, invited_by
  )
  VALUES (
    v_academy_id, v_clean_email, NULLIF(trim(COALESCE(p_full_name, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_relationship, '')), ''), 'Titular'),
    p_student_ids, v_token_hash, 'pending', v_expires, auth.uid()
  )
  RETURNING id INTO v_inv_id;

  PERFORM public.write_platform_audit(
    'client_invitation.created', 'invitation', v_inv_id::text, v_clean_email, v_academy_id,
    'Invitación de un solo uso creada para acceso al portal de clientes.',
    NULL, jsonb_build_object('email', v_clean_email, 'student_count', array_length(p_student_ids, 1), 'expires_at', v_expires)
  );

  RETURN jsonb_build_object(
    'invitation_id', v_inv_id,
    'raw_token', v_raw_token,
    'expires_at', v_expires,
    'email', v_clean_email
  );
END;
$$;

-- 4. Staff resends invitation (rotates single-use token & extends expiration)
CREATE OR REPLACE FUNCTION public.resend_client_invitation(
  p_invitation_id uuid,
  p_expires_hours integer DEFAULT 72
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_inv public.client_invitations%ROWTYPE;
  v_raw_token text;
  v_token_hash text;
  v_expires timestamptz;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para reenviar invitaciones.';
  END IF;

  SELECT * INTO v_inv
  FROM public.client_invitations
  WHERE id = p_invitation_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada en esta academia.';
  END IF;
  IF v_inv.status = 'accepted' THEN
    RAISE EXCEPTION 'Esta invitación ya fue aceptada y no puede reenviarse.';
  END IF;

  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');
  v_expires := now() + make_interval(hours => GREATEST(1, LEAST(COALESCE(p_expires_hours, 72), 336)));

  UPDATE public.client_invitations
  SET token_hash = v_token_hash,
      status = 'pending',
      expires_at = v_expires,
      resend_count = v_inv.resend_count + 1
  WHERE id = p_invitation_id;

  PERFORM public.write_platform_audit(
    'client_invitation.resent', 'invitation', p_invitation_id::text, v_inv.email, v_academy_id,
    'Invitación reenviada con nuevo enlace de un solo uso.',
    NULL, jsonb_build_object('resend_count', v_inv.resend_count + 1, 'expires_at', v_expires)
  );

  RETURN jsonb_build_object(
    'invitation_id', p_invitation_id,
    'raw_token', v_raw_token,
    'expires_at', v_expires,
    'email', v_inv.email,
    'full_name', v_inv.full_name
  );
END;
$$;

-- 5. Staff revokes client invitation
CREATE OR REPLACE FUNCTION public.revoke_client_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_inv public.client_invitations%ROWTYPE;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para revocar invitaciones.';
  END IF;

  SELECT * INTO v_inv
  FROM public.client_invitations
  WHERE id = p_invitation_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada.';
  END IF;

  UPDATE public.client_invitations SET status = 'revoked' WHERE id = p_invitation_id;

  PERFORM public.write_platform_audit(
    'client_invitation.revoked', 'invitation', p_invitation_id::text, v_inv.email, v_academy_id,
    'Invitación de cliente revocada.',
    jsonb_build_object('status', v_inv.status), jsonb_build_object('status', 'revoked')
  );

  RETURN jsonb_build_object('revoked', true);
END;
$$;

-- 6. Public inspection of a single-use client invitation token (safe metadata only)
CREATE OR REPLACE FUNCTION public.inspect_client_invitation(p_raw_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
  v_inv public.client_invitations%ROWTYPE;
  v_academy public.academies%ROWTYPE;
  v_student_names text[];
  v_effective_status text;
BEGIN
  IF p_raw_token IS NULL OR length(trim(p_raw_token)) < 16 THEN
    RETURN jsonb_build_object('valid', false, 'status', 'invalid');
  END IF;

  v_hash := encode(extensions.digest(trim(p_raw_token), 'sha256'), 'hex');
  SELECT * INTO v_inv FROM public.client_invitations WHERE token_hash = v_hash LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'status', 'invalid');
  END IF;

  SELECT * INTO v_academy FROM public.academies WHERE id = v_inv.academy_id;

  v_effective_status := v_inv.status;
  IF v_inv.status = 'pending' AND v_inv.expires_at <= now() THEN
    v_effective_status := 'expired';
  END IF;

  SELECT array_agg(s.full_name ORDER BY s.full_name)
  INTO v_student_names
  FROM public.students s
  WHERE s.id = ANY(v_inv.student_ids);

  RETURN jsonb_build_object(
    'valid', (v_effective_status = 'pending' AND v_academy.status = 'active'),
    'status', v_effective_status,
    'academy_name', v_academy.name,
    'academy_status', v_academy.status,
    'email', v_inv.email,
    'full_name', v_inv.full_name,
    'relationship', v_inv.relationship,
    'student_names', COALESCE(v_student_names, ARRAY[]::text[]),
    'expires_at', v_inv.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inspect_client_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inspect_client_invitation(text) TO anon, authenticated;

-- 7. Authenticated client accepts single-use invitation (strictly verifies email match & consumes token)
CREATE OR REPLACE FUNCTION public.accept_client_invitation(p_raw_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
  v_inv public.client_invitations%ROWTYPE;
  v_academy public.academies%ROWTYPE;
  v_user_email text;
  v_sid uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión con tu cuenta verificada para aceptar la invitación.';
  END IF;

  SELECT lower(trim(email)) INTO v_user_email FROM auth.users WHERE id = auth.uid();
  IF v_user_email IS NULL THEN
    RAISE EXCEPTION 'Cuenta de usuario no encontrada.';
  END IF;

  v_hash := encode(extensions.digest(trim(COALESCE(p_raw_token, '')), 'sha256'), 'hex');
  SELECT * INTO v_inv FROM public.client_invitations WHERE token_hash = v_hash FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enlace de invitación inválido.';
  END IF;

  IF v_inv.status = 'accepted' THEN
    IF v_inv.accepted_by = auth.uid() THEN
      RETURN jsonb_build_object('accepted', true, 'already_accepted', true);
    END IF;
    RAISE EXCEPTION 'Este enlace de activación ya fue utilizado.';
  END IF;

  IF v_inv.status = 'revoked' THEN
    RAISE EXCEPTION 'Esta invitación fue revocada por la academia.';
  END IF;

  IF v_inv.expires_at <= now() OR v_inv.status = 'expired' THEN
    UPDATE public.client_invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'Esta invitación ha vencido. Solicita a la academia que te reenvíe un nuevo enlace.';
  END IF;

  IF lower(trim(v_inv.email)) <> v_user_email THEN
    RAISE EXCEPTION 'Esta invitación fue emitida para % y estás autenticado como %. Inicia sesión con el correo invitado.', v_inv.email, v_user_email;
  END IF;

  SELECT * INTO v_academy FROM public.academies WHERE id = v_inv.academy_id;
  IF v_academy.status <> 'active' THEN
    RAISE EXCEPTION 'La academia no se encuentra activa en este momento.';
  END IF;

  -- Link every invited student profile explicitly
  FOREACH v_sid IN ARRAY v_inv.student_ids LOOP
    INSERT INTO public.client_student_links (
      academy_id, profile_id, student_id, relationship, status, verified_via, linked_by
    )
    VALUES (
      v_inv.academy_id, auth.uid(), v_sid, v_inv.relationship, 'active', 'invitation', v_inv.invited_by
    )
    ON CONFLICT (academy_id, profile_id, student_id) DO UPDATE
      SET status = 'active', relationship = EXCLUDED.relationship, verified_via = 'invitation';
  END LOOP;

  UPDATE public.client_invitations
  SET status = 'accepted', used_at = now(), accepted_by = auth.uid()
  WHERE id = v_inv.id;

  UPDATE public.profiles
  SET is_active = true,
      full_name = COALESCE(NULLIF(trim(full_name), ''), COALESCE(v_inv.full_name, split_part(v_user_email, '@', 1)))
  WHERE id = auth.uid();

  PERFORM public.write_platform_audit(
    'client_invitation.accepted', 'client_link', v_inv.id::text, v_user_email, v_inv.academy_id,
    'Cliente activó su cuenta y vinculó perfiles mediante enlace verificado de un solo uso.',
    NULL, jsonb_build_object('student_ids', v_inv.student_ids, 'relationship', v_inv.relationship)
  );

  RETURN jsonb_build_object(
    'accepted', true,
    'academy_name', v_academy.name,
    'linked_count', array_length(v_inv.student_ids, 1)
  );
END;
$$;

-- 8. Staff reviews (approves or rejects) a client registration request
CREATE OR REPLACE FUNCTION public.review_client_registration_request(
  p_request_id uuid,
  p_decision text,
  p_student_id uuid DEFAULT NULL,
  p_create_student boolean DEFAULT false,
  p_review_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_req public.client_registration_requests%ROWTYPE;
  v_target_student_id uuid;
  v_inv_res jsonb;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para aprobar o rechazar solicitudes.';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decisión inválida.';
  END IF;

  SELECT * INTO v_req
  FROM public.client_registration_requests
  WHERE id = p_request_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solicitud no encontrada en esta academia.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Esta solicitud ya fue revisada anteriormente.';
  END IF;

  IF p_decision = 'rejected' THEN
    UPDATE public.client_registration_requests
    SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
        review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), '')
    WHERE id = p_request_id;

    PERFORM public.write_platform_audit(
      'client_request.rejected', 'client_request', p_request_id::text, v_req.applicant_email, v_academy_id,
      COALESCE(NULLIF(trim(COALESCE(p_review_notes, '')), ''), 'Solicitud rechazada.'),
      jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected')
    );

    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  -- Approval requires linking to an explicit existing student OR creating one now
  IF p_student_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND academy_id = v_academy_id) THEN
      RAISE EXCEPTION 'La ficha de alumno seleccionada no pertenece a esta academia.';
    END IF;
    v_target_student_id := p_student_id;
  ELSIF p_create_student THEN
    INSERT INTO public.students (
      academy_id, full_name, birth_date, is_minor, email, phone, level_code, status, notes, created_by
    )
    VALUES (
      v_academy_id, v_req.student_name, v_req.student_birth_date, v_req.is_guardian,
      CASE WHEN v_req.is_guardian THEN NULL ELSE v_req.applicant_email END,
      CASE WHEN v_req.is_guardian THEN NULL ELSE v_req.applicant_phone END,
      COALESCE(v_req.requested_level_code, 'principiante'), 'active',
      v_req.notes, auth.uid()
    )
    RETURNING id INTO v_target_student_id;

    IF v_req.is_guardian THEN
      INSERT INTO public.guardians (academy_id, student_id, full_name, relationship, phone, email, is_primary)
      VALUES (
        v_academy_id, v_target_student_id, v_req.applicant_name, v_req.relationship,
        COALESCE(v_req.applicant_phone, 'Pendiente'), v_req.applicant_email, true
      );
    END IF;
  ELSE
    RAISE EXCEPTION 'Para aprobar la solicitud debes vincular una ficha existente o crear una nueva ficha de alumno.';
  END IF;

  UPDATE public.client_registration_requests
  SET status = 'approved',
      linked_student_id = v_target_student_id,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), '')
  WHERE id = p_request_id;

  -- If requester submitted while authenticated, link directly; otherwise issue single-use activation invitation
  IF v_req.profile_id IS NOT NULL THEN
    INSERT INTO public.client_student_links (
      academy_id, profile_id, student_id, relationship, status, verified_via, linked_by
    )
    VALUES (
      v_academy_id, v_req.profile_id, v_target_student_id, v_req.relationship, 'active', 'request_approval', auth.uid()
    )
    ON CONFLICT (academy_id, profile_id, student_id) DO UPDATE
      SET status = 'active', verified_via = 'request_approval';

    UPDATE public.profiles SET is_active = true WHERE id = v_req.profile_id;

    PERFORM public.write_platform_audit(
      'client_request.approved', 'client_request', p_request_id::text, v_req.applicant_email, v_academy_id,
      'Solicitud aprobada y cuenta vinculada directamente a ficha de alumno.',
      NULL, jsonb_build_object('student_id', v_target_student_id)
    );

    RETURN jsonb_build_object('status', 'approved', 'student_id', v_target_student_id, 'linked_directly', true);
  ELSE
    v_inv_res := public.create_client_invitation(
      v_req.applicant_email,
      v_req.applicant_name,
      v_req.relationship,
      ARRAY[v_target_student_id],
      72
    );

    PERFORM public.write_platform_audit(
      'client_request.approved', 'client_request', p_request_id::text, v_req.applicant_email, v_academy_id,
      'Solicitud aprobada e invitación segura de activación generada.',
      NULL, jsonb_build_object('student_id', v_target_student_id, 'invitation_id', v_inv_res->>'invitation_id')
    );

    RETURN jsonb_build_object(
      'status', 'approved',
      'student_id', v_target_student_id,
      'linked_directly', false,
      'raw_token', v_inv_res->>'raw_token',
      'invitation_id', v_inv_res->>'invitation_id',
      'email', v_req.applicant_email,
      'full_name', v_req.applicant_name
    );
  END IF;
END;
$$;

-- 9. Client Portal: Safe list of available classes with capacity & waitlist counts (no other students' PII)
CREATE OR REPLACE FUNCTION public.client_list_available_classes(
  p_student_id uuid,
  p_from_date date DEFAULT current_date,
  p_to_date date DEFAULT (current_date + 30)
)
RETURNS TABLE (
  id uuid,
  title text,
  class_date date,
  start_time time,
  end_time time,
  duration_minutes integer,
  level_code text,
  capacity integer,
  lane_or_pool text,
  instructor_name text,
  enrolled_count bigint,
  waitlist_count bigint,
  my_status text,
  my_waitlist_position integer,
  can_cancel_on_time boolean,
  cancel_deadline timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para consultar clases de este perfil.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_student.academy_id;

  RETURN QUERY
  SELECT
    c.id,
    c.title,
    c.class_date,
    c.start_time,
    c.end_time,
    c.duration_minutes,
    c.level_code,
    c.capacity,
    c.lane_or_pool,
    i.full_name AS instructor_name,
    (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.status = 'enrolled') AS enrolled_count,
    (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.status = 'waitlisted') AS waitlist_count,
    (SELECT ce.status FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.student_id = p_student_id LIMIT 1) AS my_status,
    (SELECT ce.waitlist_position FROM public.class_enrollments ce WHERE ce.class_id = c.id AND ce.student_id = p_student_id LIMIT 1) AS my_waitlist_position,
    (now() <= (((c.class_date + c.start_time) AT TIME ZONE COALESCE(v_settings.timezone, 'America/Mexico_City')) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24)))) AS can_cancel_on_time,
    (((c.class_date + c.start_time) AT TIME ZONE COALESCE(v_settings.timezone, 'America/Mexico_City')) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24))) AS cancel_deadline
  FROM public.classes c
  LEFT JOIN public.instructors i ON i.id = c.instructor_id
  WHERE c.academy_id = v_student.academy_id
    AND c.status = 'scheduled'
    AND c.class_date BETWEEN p_from_date AND p_to_date
  ORDER BY c.class_date ASC, c.start_time ASC;
END;
$$;

-- 10. Client Portal: Atomic Booking (anti-duplicate, anti-overbooking, optional level check & waitlist)
CREATE OR REPLACE FUNCTION public.client_book_class(
  p_class_id uuid,
  p_student_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_class public.classes%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_existing public.class_enrollments%ROWTYPE;
  v_enrolled_count integer;
  v_class_start timestamptz;
  v_next_pos integer;
  v_new_status text;
  v_enrollment_id uuid;
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para reservar clases para este alumno.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  IF v_student.status <> 'active' THEN
    RAISE EXCEPTION 'La ficha del alumno debe estar activa para realizar reservas.';
  END IF;

  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id AND academy_id = v_student.academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada en tu academia.';
  END IF;
  IF v_class.status <> 'scheduled' THEN
    RAISE EXCEPTION 'Esta clase ya no está disponible para reservar.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_student.academy_id;

  v_class_start := (v_class.class_date + v_class.start_time) AT TIME ZONE COALESCE(v_settings.timezone, 'America/Mexico_City');
  IF v_class_start <= now() THEN
    RAISE EXCEPTION 'No se puede reservar una clase que ya comenzó o finalizó.';
  END IF;

  IF COALESCE(v_settings.enforce_level_compatibility, false) AND v_student.level_code <> v_class.level_code THEN
    RAISE EXCEPTION 'Esta clase corresponde al nivel "%" y el perfil del alumno está en nivel "%".', v_class.level_code, v_student.level_code;
  END IF;

  IF NOT COALESCE(v_settings.allow_negative_balance, false) AND v_student.balance_minutes < v_class.duration_minutes THEN
    RAISE EXCEPTION 'Saldo insuficiente para reservar (% min disponibles, la clase dura % min). Contacta a la academia para recargar tu paquete.', v_student.balance_minutes, v_class.duration_minutes;
  END IF;

  SELECT * INTO v_existing
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id;

  IF FOUND AND v_existing.status IN ('enrolled', 'waitlisted') THEN
    RAISE EXCEPTION 'Ya existe una reserva o lugar en lista de espera para esta clase.';
  END IF;

  SELECT count(*) INTO v_enrolled_count
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND status = 'enrolled';

  IF v_enrolled_count < v_class.capacity THEN
    v_new_status := 'enrolled';
    v_next_pos := NULL;
  ELSIF COALESCE(v_settings.enable_waitlist, true) THEN
    v_new_status := 'waitlisted';
    SELECT COALESCE(max(waitlist_position), 0) + 1 INTO v_next_pos
    FROM public.class_enrollments
    WHERE class_id = p_class_id AND status = 'waitlisted';
  ELSE
    RAISE EXCEPTION 'La clase alcanzó su cupo máximo (% alumnos) y no tiene lista de espera activa.', v_class.capacity;
  END IF;

  IF FOUND THEN
    UPDATE public.class_enrollments
    SET status = v_new_status,
        booked_by_role = 'client',
        waitlist_position = v_next_pos,
        enrolled_at = now(),
        cancelled_at = NULL,
        cancellation_reason = NULL,
        cancelled_within_deadline = NULL,
        penalty_minutes = 0,
        enrolled_by = auth.uid()
    WHERE id = v_existing.id
    RETURNING id INTO v_enrollment_id;
  ELSE
    INSERT INTO public.class_enrollments (
      academy_id, class_id, student_id, status, booked_by_role,
      waitlist_position, enrolled_by, is_demo
    )
    VALUES (
      v_student.academy_id, p_class_id, p_student_id, v_new_status, 'client',
      v_next_pos, auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_enrollment_id;
  END IF;

  RETURN jsonb_build_object(
    'enrollment_id', v_enrollment_id,
    'status', v_new_status,
    'waitlist_position', v_next_pos
  );
END;
$$;

-- 11. Client Portal: Timezone-Aware Booking Cancellation with Configurable Late Policy
CREATE OR REPLACE FUNCTION public.client_cancel_booking(
  p_class_id uuid,
  p_student_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_class public.classes%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_enrollment public.class_enrollments%ROWTYPE;
  v_class_start timestamptz;
  v_deadline timestamptz;
  v_on_time boolean;
  v_penalty_minutes integer := 0;
  v_new_balance integer;
  v_existing_att public.attendances%ROWTYPE;
  v_att_id uuid;
  v_remaining integer;
  v_pkg RECORD;
  v_take integer;
  v_mov_id uuid;
  v_rule jsonb;
  v_percent numeric;
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para cancelar reservas de este alumno.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id AND academy_id = v_student.academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada.';
  END IF;

  SELECT * INTO v_enrollment
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id
  FOR UPDATE;

  IF NOT FOUND OR v_enrollment.status NOT IN ('enrolled', 'waitlisted') THEN
    RAISE EXCEPTION 'No hay una reserva activa para cancelar en esta clase.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_student.academy_id;

  -- Waitlist cancellation never consumes credit
  IF v_enrollment.status = 'waitlisted' THEN
    UPDATE public.class_enrollments
    SET status = 'cancelled',
        waitlist_position = NULL,
        cancelled_at = now(),
        cancelled_within_deadline = true,
        penalty_minutes = 0,
        cancellation_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Salida de lista de espera por cliente')
    WHERE id = v_enrollment.id;

    RETURN jsonb_build_object('status', 'cancelled', 'on_time', true, 'penalty_minutes', 0, 'balance_minutes', v_student.balance_minutes);
  END IF;

  v_class_start := (v_class.class_date + v_class.start_time) AT TIME ZONE COALESCE(v_settings.timezone, 'America/Mexico_City');
  IF v_class_start <= now() THEN
    RAISE EXCEPTION 'No es posible cancelar una clase que ya comenzó.';
  END IF;

  v_deadline := v_class_start - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24));
  v_on_time := (now() <= v_deadline);

  IF v_on_time THEN
    UPDATE public.class_enrollments
    SET status = 'cancelled',
        cancelled_at = now(),
        cancelled_within_deadline = true,
        penalty_minutes = 0,
        cancellation_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Cancelación dentro del plazo por cliente')
    WHERE id = v_enrollment.id;

    RETURN jsonb_build_object(
      'status', 'cancelled',
      'on_time', true,
      'penalty_minutes', 0,
      'balance_minutes', v_student.balance_minutes
    );
  END IF;

  -- Late cancellation: obey configurable late_cancellation_action
  IF COALESCE(v_settings.late_cancellation_action, 'consume_credit') = 'consume_credit' THEN
    v_rule := COALESCE(v_settings.attendance_deduction_rules->'cancelled_late', '{}'::jsonb);
    v_percent := COALESCE((v_rule->>'percent')::numeric, 100);
    IF COALESCE((v_rule->>'deduct')::boolean, true) THEN
      v_penalty_minutes := GREATEST(0, ROUND((v_class.duration_minutes * v_percent) / 100.0)::integer);
    END IF;
  END IF;

  UPDATE public.class_enrollments
  SET status = 'cancelled_late',
      cancelled_at = now(),
      cancelled_within_deadline = false,
      penalty_minutes = v_penalty_minutes,
      cancellation_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Cancelación fuera de plazo por cliente')
  WHERE id = v_enrollment.id;

  v_new_balance := v_student.balance_minutes;

  -- Idempotently record attendance & balance movement if penalty > 0
  IF v_penalty_minutes > 0 THEN
    SELECT * INTO v_existing_att FROM public.attendances WHERE class_id = p_class_id AND student_id = p_student_id FOR UPDATE;
    IF NOT FOUND THEN
      v_new_balance := v_student.balance_minutes - v_penalty_minutes;

      INSERT INTO public.attendances (
        academy_id, class_id, student_id, enrollment_id, status,
        time_mode, consumed_minutes, charged_minutes, notes, recorded_by, is_demo
      )
      VALUES (
        v_student.academy_id, p_class_id, p_student_id, v_enrollment.id, 'cancelled_late',
        'scheduled_duration', v_penalty_minutes, v_penalty_minutes,
        COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Cancelación fuera del plazo de ' || COALESCE(v_settings.cancellation_notice_hours, 24) || 'h'),
        auth.uid(), v_class.is_demo OR v_student.is_demo
      )
      RETURNING id INTO v_att_id;

      UPDATE public.students SET balance_minutes = v_new_balance WHERE id = p_student_id;

      v_remaining := v_penalty_minutes;
      FOR v_pkg IN
        SELECT * FROM public.student_packages
        WHERE student_id = p_student_id AND academy_id = v_student.academy_id
          AND status = 'active' AND remaining_minutes > 0
          AND (expires_at IS NULL OR expires_at >= current_date)
        ORDER BY expires_at ASC NULLS LAST, assigned_at ASC
        FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_take := LEAST(v_pkg.remaining_minutes, v_remaining);
        UPDATE public.student_packages
        SET remaining_minutes = v_pkg.remaining_minutes - v_take,
            status = CASE WHEN v_pkg.remaining_minutes - v_take = 0 THEN 'exhausted' ELSE 'active' END
        WHERE id = v_pkg.id;
        v_remaining := v_remaining - v_take;
      END LOOP;

      INSERT INTO public.balance_movements (
        academy_id, student_id, attendance_id, movement_type, delta_minutes,
        balance_after_minutes, reason, recorded_by, is_demo
      )
      VALUES (
        v_student.academy_id, p_student_id, v_att_id, 'consumption', -v_penalty_minutes, v_new_balance,
        'Cancelación tardía (fuera de plazo) - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')',
        auth.uid(), v_class.is_demo OR v_student.is_demo
      )
      RETURNING id INTO v_mov_id;

      UPDATE public.attendances SET last_movement_id = v_mov_id WHERE id = v_att_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'status', 'cancelled_late',
    'on_time', false,
    'penalty_minutes', v_penalty_minutes,
    'balance_minutes', v_new_balance
  );
END;
$$;

-- 12. Client Portal: Update own linked student's contact info only (cannot touch balance/level/status)
CREATE OR REPLACE FUNCTION public.client_update_student_profile(
  p_student_id uuid,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_emergency_contact text DEFAULT NULL,
  p_medical_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para actualizar este perfil.';
  END IF;

  UPDATE public.students
  SET phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
      email = NULLIF(trim(COALESCE(p_email, '')), ''),
      emergency_contact = NULLIF(trim(COALESCE(p_emergency_contact, '')), ''),
      medical_notes = NULLIF(trim(COALESCE(p_medical_notes, '')), '')
  WHERE id = p_student_id;

  RETURN jsonb_build_object('updated', true);
END;
$$;

-- 13. Upgrade record_attendance() to support scheduled_duration vs actual_minutes + configurable no_show/late_cancel + movement trace
DROP FUNCTION IF EXISTS public.record_attendance(uuid, uuid, text, text, integer);

CREATE OR REPLACE FUNCTION public.record_attendance(
  p_class_id uuid,
  p_student_id uuid,
  p_status text,
  p_notes text DEFAULT NULL,
  p_custom_minutes integer DEFAULT NULL,
  p_time_mode text DEFAULT 'scheduled_duration',
  p_actual_minutes integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_role text;
  v_class public.classes%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_existing public.attendances%ROWTYPE;
  v_has_existing boolean := false;
  v_enrollment_id uuid;
  v_rule jsonb;
  v_should_deduct boolean;
  v_percent numeric;
  v_base_minutes integer;
  v_effective_mode text;
  v_target_minutes integer;
  v_prev_charged integer := 0;
  v_diff integer;
  v_new_balance integer;
  v_attendance_id uuid;
  v_movement_id uuid := NULL;
  v_remaining_to_apply integer;
  v_pkg RECORD;
  v_take integer;
  v_add integer;
  v_movement_type text;
  v_reason text;
  v_status_label text;
BEGIN
  v_academy_id := public.current_academy_id();
  v_role := public.current_user_role();
  IF v_academy_id IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Tu cuenta no tiene acceso activo a una academia.';
  END IF;

  IF p_status NOT IN ('present', 'absent', 'late', 'cancelled_on_time', 'cancelled_late', 'excused') THEN
    RAISE EXCEPTION 'Estado de asistencia no válido.';
  END IF;

  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id AND academy_id = v_academy_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada en esta academia.';
  END IF;

  IF v_role = 'instructor' AND v_class.instructor_id IS DISTINCT FROM public.current_instructor_id() THEN
    RAISE EXCEPTION 'Solo puedes pasar lista en tus propias clases asignadas.';
  END IF;

  IF v_class.status = 'cancelled' THEN
    RAISE EXCEPTION 'No se puede registrar asistencia en una clase cancelada.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_academy_id;
  SELECT * INTO v_student FROM public.students WHERE id = p_student_id AND academy_id = v_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado en esta academia.';
  END IF;

  SELECT id INTO v_enrollment_id
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id AND academy_id = v_academy_id
  LIMIT 1;

  v_rule := COALESCE(v_settings.attendance_deduction_rules->p_status, '{}'::jsonb);
  v_should_deduct := COALESCE((v_rule->>'deduct')::boolean, false);
  v_percent := COALESCE((v_rule->>'percent')::numeric, CASE WHEN v_should_deduct THEN 100 ELSE 0 END);
  v_status_label := COALESCE(v_rule->>'label', p_status);

  -- Respect high-level configurable no-show / late-cancel action switches
  IF p_status = 'absent' AND COALESCE(v_settings.no_show_action, 'consume_credit') = 'keep_credit' THEN
    v_should_deduct := false;
  END IF;
  IF p_status = 'cancelled_late' AND COALESCE(v_settings.late_cancellation_action, 'consume_credit') = 'keep_credit' THEN
    v_should_deduct := false;
  END IF;

  v_effective_mode := CASE
    WHEN p_time_mode = 'actual_minutes' AND p_actual_minutes IS NOT NULL THEN 'actual_minutes'
    ELSE 'scheduled_duration'
  END;

  IF p_actual_minutes IS NOT NULL AND p_actual_minutes < 0 THEN
    RAISE EXCEPTION 'El tiempo real asistido no puede ser negativo.';
  END IF;

  v_base_minutes := CASE
    WHEN v_effective_mode = 'actual_minutes' THEN p_actual_minutes
    ELSE v_class.duration_minutes
  END;

  IF p_custom_minutes IS NOT NULL AND v_role IN ('admin', 'reception') THEN
    IF p_custom_minutes < 0 THEN
      RAISE EXCEPTION 'Los minutos consumidos no pueden ser negativos.';
    END IF;
    v_target_minutes := p_custom_minutes;
  ELSIF v_should_deduct THEN
    IF v_effective_mode = 'actual_minutes' THEN
      v_target_minutes := GREATEST(0, v_base_minutes);
    ELSE
      v_target_minutes := GREATEST(0, ROUND((v_base_minutes * v_percent) / 100.0)::integer);
    END IF;
  ELSE
    v_target_minutes := 0;
  END IF;

  SELECT * INTO v_existing
  FROM public.attendances
  WHERE class_id = p_class_id AND student_id = p_student_id
  FOR UPDATE;

  IF FOUND THEN
    v_has_existing := true;
    v_prev_charged := v_existing.charged_minutes;
    v_attendance_id := v_existing.id;
  END IF;

  v_diff := v_target_minutes - v_prev_charged;
  v_new_balance := v_student.balance_minutes - v_diff;

  IF v_diff > 0 AND NOT COALESCE(v_settings.allow_negative_balance, false) AND v_new_balance < 0 THEN
    RAISE EXCEPTION 'Saldo insuficiente para % (disponible: % min, requerido: % min). Asigna un paquete o habilita saldo negativo en Configuración.',
      v_student.full_name, v_student.balance_minutes, v_diff;
  END IF;

  IF v_has_existing THEN
    UPDATE public.attendances
    SET status = p_status,
        time_mode = v_effective_mode,
        actual_minutes = CASE WHEN v_effective_mode = 'actual_minutes' THEN p_actual_minutes ELSE NULL END,
        consumed_minutes = v_target_minutes,
        charged_minutes = v_target_minutes,
        notes = NULLIF(trim(p_notes), ''),
        recorded_by = auth.uid()
    WHERE id = v_attendance_id;
  ELSE
    INSERT INTO public.attendances (
      academy_id, class_id, student_id, enrollment_id, status,
      time_mode, actual_minutes, consumed_minutes, charged_minutes, notes, recorded_by, is_demo
    )
    VALUES (
      v_academy_id, p_class_id, p_student_id, v_enrollment_id, p_status,
      v_effective_mode,
      CASE WHEN v_effective_mode = 'actual_minutes' THEN p_actual_minutes ELSE NULL END,
      v_target_minutes, v_target_minutes, NULLIF(trim(p_notes), ''), auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_attendance_id;
  END IF;

  IF v_diff <> 0 THEN
    UPDATE public.students SET balance_minutes = v_new_balance WHERE id = p_student_id;

    IF v_diff > 0 THEN
      v_remaining_to_apply := v_diff;
      FOR v_pkg IN
        SELECT * FROM public.student_packages
        WHERE student_id = p_student_id AND academy_id = v_academy_id
          AND status = 'active' AND remaining_minutes > 0
          AND (expires_at IS NULL OR expires_at >= current_date)
        ORDER BY expires_at ASC NULLS LAST, assigned_at ASC
        FOR UPDATE
      LOOP
        EXIT WHEN v_remaining_to_apply <= 0;
        v_take := LEAST(v_pkg.remaining_minutes, v_remaining_to_apply);
        UPDATE public.student_packages
        SET remaining_minutes = v_pkg.remaining_minutes - v_take,
            status = CASE WHEN v_pkg.remaining_minutes - v_take = 0 THEN 'exhausted' ELSE 'active' END
        WHERE id = v_pkg.id;
        v_remaining_to_apply := v_remaining_to_apply - v_take;
      END LOOP;

      IF v_has_existing THEN
        v_movement_type := 'adjustment';
        v_reason := 'Ajuste por corrección de asistencia (' || v_status_label || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
      ELSE
        v_movement_type := 'consumption';
        v_reason := 'Asistencia (' || v_status_label || CASE WHEN v_effective_mode = 'actual_minutes' THEN ', tiempo real' ELSE '' END || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
      END IF;
    ELSE
      v_remaining_to_apply := ABS(v_diff);
      FOR v_pkg IN
        SELECT * FROM public.student_packages
        WHERE student_id = p_student_id AND academy_id = v_academy_id
          AND status IN ('active', 'exhausted') AND remaining_minutes < total_minutes
          AND (expires_at IS NULL OR expires_at >= current_date)
        ORDER BY assigned_at DESC
        FOR UPDATE
      LOOP
        EXIT WHEN v_remaining_to_apply <= 0;
        v_add := LEAST(v_pkg.total_minutes - v_pkg.remaining_minutes, v_remaining_to_apply);
        UPDATE public.student_packages
        SET remaining_minutes = v_pkg.remaining_minutes + v_add, status = 'active'
        WHERE id = v_pkg.id;
        v_remaining_to_apply := v_remaining_to_apply - v_add;
      END LOOP;

      v_movement_type := 'refund';
      v_reason := 'Devolución por corrección de asistencia (' || v_status_label || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
    END IF;

    INSERT INTO public.balance_movements (
      academy_id, student_id, attendance_id, movement_type, delta_minutes,
      balance_after_minutes, reason, recorded_by, is_demo
    )
    VALUES (
      v_academy_id, p_student_id, v_attendance_id, v_movement_type, -v_diff,
      v_new_balance, v_reason, auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_movement_id;

    UPDATE public.attendances SET last_movement_id = v_movement_id WHERE id = v_attendance_id;
  END IF;

  RETURN jsonb_build_object(
    'attendance_id', v_attendance_id,
    'movement_id', v_movement_id,
    'charged_minutes', v_target_minutes,
    'delta_applied', -v_diff,
    'balance_minutes', v_new_balance,
    'ledger_updated', (v_diff <> 0)
  );
END;
$$;

-- Harden EXECUTE grants on all new authenticated-only RPCs
REVOKE ALL ON FUNCTION public.create_client_invitation(text, text, text, uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_client_invitation(text, text, text, uuid[], integer) TO authenticated;

REVOKE ALL ON FUNCTION public.resend_client_invitation(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resend_client_invitation(uuid, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_client_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_client_invitation(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_client_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_client_invitation(text) TO authenticated;

REVOKE ALL ON FUNCTION public.review_client_registration_request(uuid, text, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_client_registration_request(uuid, text, uuid, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.client_list_available_classes(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_list_available_classes(uuid, date, date) TO authenticated;

REVOKE ALL ON FUNCTION public.client_book_class(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_book_class(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.client_cancel_booking(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_cancel_booking(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.client_update_student_profile(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_update_student_profile(uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.record_attendance(uuid, uuid, text, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_attendance(uuid, uuid, text, text, integer, text, integer) TO authenticated;
