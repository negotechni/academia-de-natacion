-- Migration 0013: Safe IANA timezone resolution helper for booking/cancellation deadlines
-- Prevents PostgreSQL 22023 errors if an academy setting contains a mistyped timezone.

CREATE OR REPLACE FUNCTION public.safe_academy_timezone(
  p_tz text,
  p_fallback text DEFAULT 'America/Mexico_City'
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean text := trim(COALESCE(p_tz, ''));
  v_matched text;
BEGIN
  IF v_clean <> '' THEN
    SELECT name INTO v_matched
    FROM pg_catalog.pg_timezone_names
    WHERE lower(name) = lower(v_clean)
    LIMIT 1;

    IF v_matched IS NOT NULL THEN
      RETURN v_matched;
    END IF;
  END IF;

  RETURN p_fallback;
END;
$$;

-- Correct mistyped timezone if present in existing settings
UPDATE public.academy_settings
SET timezone = 'America/Managua'
WHERE timezone = 'America/Managua_city';

UPDATE public.academies a
SET timezone = s.timezone
FROM public.academy_settings s
WHERE s.academy_id = a.id
  AND s.timezone = 'America/Managua'
  AND a.timezone <> s.timezone;

-- Update client_list_available_classes to use safe_academy_timezone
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
  v_tz text;
BEGIN
  IF NOT public.is_linked_client_of_student(p_student_id) THEN
    RAISE EXCEPTION 'No tienes permiso para consultar clases de este perfil.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_student.academy_id;
  v_tz := public.safe_academy_timezone(v_settings.timezone);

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
    (now() <= (((c.class_date + c.start_time) AT TIME ZONE v_tz) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24)))) AS can_cancel_on_time,
    (((c.class_date + c.start_time) AT TIME ZONE v_tz) - make_interval(hours => COALESCE(v_settings.cancellation_notice_hours, 24))) AS cancel_deadline
  FROM public.classes c
  LEFT JOIN public.instructors i ON i.id = c.instructor_id
  WHERE c.academy_id = v_student.academy_id
    AND c.status = 'scheduled'
    AND c.class_date BETWEEN p_from_date AND p_to_date
  ORDER BY c.class_date ASC, c.start_time ASC;
END;
$$;

-- Update client_book_class to use safe_academy_timezone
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
  v_tz text;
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
  v_tz := public.safe_academy_timezone(v_settings.timezone);

  v_class_start := (v_class.class_date + v_class.start_time) AT TIME ZONE v_tz;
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

-- Update client_cancel_booking to use safe_academy_timezone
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
  v_tz text;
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

  v_tz := public.safe_academy_timezone(v_settings.timezone);
  v_class_start := (v_class.class_date + v_class.start_time) AT TIME ZONE v_tz;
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
