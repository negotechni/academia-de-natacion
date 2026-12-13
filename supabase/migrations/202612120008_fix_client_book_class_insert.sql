-- Migration 0014: Fix client_book_class INSERT vs UPDATE check (use v_existing.id IS NOT NULL instead of FOUND after SELECT count(*))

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

  IF v_existing.id IS NOT NULL AND v_existing.status IN ('enrolled', 'waitlisted') THEN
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

  IF v_existing.id IS NOT NULL THEN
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
