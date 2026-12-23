-- Migration 0020:
-- 1. Never attach auth.uid() to client_registration_requests unless the signed-in email matches p_applicant_email.
-- 2. Double-check email match in review_client_registration_request before direct-linking a profile.
-- 3. Return account_exists + effective academy name in inspect_client_invitation (safe: caller already holds 256-bit single-use token).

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
  v_signed_email text;
  v_matching_profile_id uuid := NULL;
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

  -- ONLY attach auth.uid() if the currently signed-in account has the EXACT SAME email
  IF auth.uid() IS NOT NULL THEN
    SELECT lower(trim(email)) INTO v_signed_email FROM auth.users WHERE id = auth.uid();
    IF v_signed_email = v_clean_email THEN
      v_matching_profile_id := auth.uid();
    END IF;
  END IF;

  INSERT INTO public.client_registration_requests (
    academy_id, profile_id, applicant_name, applicant_email, applicant_phone,
    is_guardian, relationship, student_name, student_birth_date, requested_level_code, notes, status
  )
  VALUES (
    v_academy_id,
    v_matching_profile_id,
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
  v_settings public.academy_settings%ROWTYPE;
  v_student_names text[];
  v_effective_status text;
  v_account_exists boolean := false;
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
  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_inv.academy_id;

  v_effective_status := v_inv.status;
  IF v_inv.status = 'pending' AND v_inv.expires_at <= now() THEN
    v_effective_status := 'expired';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM auth.users u WHERE lower(trim(u.email)) = lower(trim(v_inv.email))
  ) INTO v_account_exists;

  SELECT array_agg(s.full_name ORDER BY s.full_name)
  INTO v_student_names
  FROM public.students s
  WHERE s.id = ANY(v_inv.student_ids);

  RETURN jsonb_build_object(
    'valid', (v_effective_status = 'pending' AND v_academy.status = 'active'),
    'status', v_effective_status,
    'academy_name', COALESCE(NULLIF(trim(v_settings.academy_name), ''), v_academy.name),
    'academy_status', v_academy.status,
    'email', v_inv.email,
    'full_name', v_inv.full_name,
    'relationship', v_inv.relationship,
    'student_names', COALESCE(v_student_names, ARRAY[]::text[]),
    'expires_at', v_inv.expires_at,
    'account_exists', v_account_exists
  );
END;
$$;

-- Also verify profile email matches applicant_email inside review_client_registration_request before direct linking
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
  v_profile_email text;
  v_can_direct_link boolean := false;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'Solo administración o recepción puede revisar solicitudes.';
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
    RAISE EXCEPTION 'Esta solicitud ya fue revisada (%).', v_req.status;
  END IF;

  IF p_decision = 'rejected' THEN
    UPDATE public.client_registration_requests
    SET status = 'rejected',
        review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), ''),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    WHERE id = p_request_id;

    PERFORM public.write_platform_audit(
      'client_request.rejected', 'client_request', p_request_id::text, v_req.applicant_email, v_academy_id,
      COALESCE(NULLIF(trim(COALESCE(p_review_notes, '')), ''), 'Solicitud de registro rechazada.'),
      jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected')
    );

    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  IF p_create_student THEN
    INSERT INTO public.students (
      academy_id, full_name, birth_date, is_minor, email, phone,
      level_code, status, notes, created_by
    )
    VALUES (
      v_academy_id,
      COALESCE(NULLIF(trim(v_req.student_name), ''), v_req.applicant_name),
      v_req.student_birth_date,
      v_req.is_guardian,
      CASE WHEN v_req.is_guardian THEN NULL ELSE v_req.applicant_email END,
      v_req.applicant_phone,
      COALESCE(NULLIF(trim(v_req.requested_level_code), ''), 'principiante'),
      'active',
      COALESCE(v_req.notes, 'Creado al aprobar solicitud de registro al portal'),
      auth.uid()
    )
    RETURNING id INTO v_target_student_id;

    IF v_req.is_guardian THEN
      INSERT INTO public.guardians (academy_id, student_id, full_name, relationship, phone, email, is_primary)
      VALUES (
        v_academy_id, v_target_student_id, v_req.applicant_name,
        v_req.relationship, COALESCE(v_req.applicant_phone, 'Sin teléfono'),
        v_req.applicant_email, true
      );
    END IF;
  ELSE
    IF p_student_id IS NULL THEN
      RAISE EXCEPTION 'Debes seleccionar una ficha de alumno existente o elegir crear una nueva ficha.';
    END IF;
    SELECT id INTO v_target_student_id
    FROM public.students
    WHERE id = p_student_id AND academy_id = v_academy_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'La ficha de alumno seleccionada no pertenece a esta academia.';
    END IF;
  END IF;

  UPDATE public.client_registration_requests
  SET status = 'approved',
      linked_student_id = v_target_student_id,
      review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_request_id;

  -- Direct-link ONLY if v_req.profile_id belongs to the EXACT SAME email as applicant_email
  IF v_req.profile_id IS NOT NULL THEN
    SELECT lower(trim(email)) INTO v_profile_email FROM auth.users WHERE id = v_req.profile_id;
    v_can_direct_link := (v_profile_email = lower(trim(v_req.applicant_email)));
  END IF;

  IF v_can_direct_link THEN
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
