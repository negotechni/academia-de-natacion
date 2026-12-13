-- Migration 0015: Fix enroll_student_in_class INSERT vs UPDATE check (use v_existing.id IS NOT NULL instead of FOUND after SELECT count(*))

CREATE OR REPLACE FUNCTION public.enroll_student_in_class(
  p_class_id uuid,
  p_student_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_class public.classes%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_enrolled_count integer;
  v_existing public.class_enrollments%ROWTYPE;
  v_enrollment_id uuid;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para inscribir alumnos en esta academia.';
  END IF;

  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id AND academy_id = v_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada en esta academia.';
  END IF;
  IF v_class.status <> 'scheduled' THEN
    RAISE EXCEPTION 'Solo se pueden inscribir alumnos en clases con estado programada.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id AND academy_id = v_academy_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado en esta academia.';
  END IF;
  IF v_student.status <> 'active' THEN
    RAISE EXCEPTION 'El alumno debe estar activo para inscribirse en una clase.';
  END IF;

  SELECT * INTO v_existing FROM public.class_enrollments WHERE class_id = p_class_id AND student_id = p_student_id;
  IF v_existing.id IS NOT NULL AND v_existing.status = 'enrolled' THEN
    RAISE EXCEPTION 'El alumno ya está inscrito en esta clase.';
  END IF;

  SELECT count(*) INTO v_enrolled_count FROM public.class_enrollments WHERE class_id = p_class_id AND status = 'enrolled';
  IF v_enrolled_count >= v_class.capacity THEN
    RAISE EXCEPTION 'La clase alcanzó su cupo máximo (% alumnos).', v_class.capacity;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.class_enrollments
    SET status = 'enrolled',
        booked_by_role = 'staff',
        waitlist_position = NULL,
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
      academy_id, class_id, student_id, status, booked_by_role, enrolled_by, is_demo
    )
    VALUES (
      v_academy_id, p_class_id, p_student_id, 'enrolled', 'staff', auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_enrollment_id;
  END IF;

  RETURN jsonb_build_object('enrollment_id', v_enrollment_id, 'enrolled_count', v_enrolled_count + 1, 'capacity', v_class.capacity);
END;
$$;
