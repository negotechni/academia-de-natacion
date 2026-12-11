-- Migration 0003: Transactional business RPC functions for packages, balances, enrollments, recurrence, and attendance

-- 1. Assign a package to a student atomically (+ optional payment registration)
CREATE OR REPLACE FUNCTION public.assign_package_to_student(
  p_student_id uuid,
  p_package_id uuid,
  p_expires_at date DEFAULT NULL,
  p_custom_price numeric DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_record_payment boolean DEFAULT false,
  p_payment_method text DEFAULT 'Efectivo',
  p_payment_reference text DEFAULT NULL,
  p_payment_status text DEFAULT 'paid'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pkg public.packages%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_effective_expires date;
  v_effective_price numeric(10, 2);
  v_student_package_id uuid;
  v_new_balance integer;
  v_payment_id uuid;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para asignar paquetes.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado.';
  END IF;

  SELECT * INTO v_pkg FROM public.packages WHERE id = p_package_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paquete no encontrado.';
  END IF;
  IF NOT v_pkg.is_active THEN
    RAISE EXCEPTION 'No se puede asignar un paquete inactivo.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE id = 1;

  v_effective_expires := COALESCE(
    p_expires_at,
    CASE WHEN v_pkg.validity_days IS NOT NULL THEN current_date + v_pkg.validity_days ELSE NULL END
  );
  v_effective_price := COALESCE(p_custom_price, v_pkg.price);

  INSERT INTO public.student_packages (
    student_id, package_id, package_name, total_minutes, remaining_minutes,
    price, expires_at, status, notes, assigned_by, is_demo
  )
  VALUES (
    p_student_id, v_pkg.id, v_pkg.name, v_pkg.total_minutes, v_pkg.total_minutes,
    v_effective_price, v_effective_expires, 'active', p_notes, auth.uid(), v_student.is_demo
  )
  RETURNING id INTO v_student_package_id;

  v_new_balance := v_student.balance_minutes + v_pkg.total_minutes;

  UPDATE public.students
  SET balance_minutes = v_new_balance
  WHERE id = p_student_id;

  INSERT INTO public.balance_movements (
    student_id, student_package_id, movement_type, delta_minutes,
    balance_after_minutes, reason, recorded_by, is_demo
  )
  VALUES (
    p_student_id,
    v_student_package_id,
    'purchase_assignment',
    v_pkg.total_minutes,
    v_new_balance,
    'Asignación de paquete: ' || v_pkg.name || COALESCE(' (' || NULLIF(trim(p_notes), '') || ')', ''),
    auth.uid(),
    v_student.is_demo
  );

  IF p_record_payment AND v_effective_price IS NOT NULL THEN
    INSERT INTO public.payments (
      student_id, student_package_id, amount, currency, payment_date,
      payment_method, status, reference, notes, recorded_by, is_demo
    )
    VALUES (
      p_student_id,
      v_student_package_id,
      v_effective_price,
      COALESCE(v_settings.currency, 'USD'),
      current_date,
      COALESCE(NULLIF(trim(p_payment_method), ''), 'Efectivo'),
      COALESCE(NULLIF(trim(p_payment_status), ''), 'paid'),
      NULLIF(trim(p_payment_reference), ''),
      'Pago por paquete: ' || v_pkg.name,
      auth.uid(),
      v_student.is_demo
    )
    RETURNING id INTO v_payment_id;
  END IF;

  RETURN jsonb_build_object(
    'student_package_id', v_student_package_id,
    'payment_id', v_payment_id,
    'balance_minutes', v_new_balance
  );
END;
$$;

-- 2. Manual balance adjustment / refund / expiration with mandatory audit reason
CREATE OR REPLACE FUNCTION public.adjust_student_balance(
  p_student_id uuid,
  p_delta_minutes integer,
  p_movement_type text,
  p_reason text,
  p_student_package_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_new_balance integer;
  v_movement_id uuid;
  v_pkg public.student_packages%ROWTYPE;
  v_new_pkg_rem integer;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para ajustar saldos.';
  END IF;

  IF p_delta_minutes IS NULL OR p_delta_minutes = 0 THEN
    RAISE EXCEPTION 'La cantidad de minutos debe ser distinta de cero.';
  END IF;

  IF p_movement_type NOT IN ('adjustment', 'refund', 'expiration') THEN
    RAISE EXCEPTION 'Tipo de movimiento manual inválido.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes indicar un motivo claro para registrar el movimiento.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE id = 1;
  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado.';
  END IF;

  v_new_balance := v_student.balance_minutes + p_delta_minutes;
  IF NOT v_settings.allow_negative_balance AND v_new_balance < 0 THEN
    RAISE EXCEPTION 'El ajuste dejaría al alumno con saldo negativo (% min). Habilita saldo negativo en Configuración o corrige el monto.', v_new_balance;
  END IF;

  IF p_student_package_id IS NOT NULL THEN
    SELECT * INTO v_pkg FROM public.student_packages
    WHERE id = p_student_package_id AND student_id = p_student_id
    FOR UPDATE;
    IF FOUND THEN
      v_new_pkg_rem := GREATEST(0, v_pkg.remaining_minutes + p_delta_minutes);
      UPDATE public.student_packages
      SET remaining_minutes = v_new_pkg_rem,
          status = CASE
            WHEN p_movement_type = 'expiration' AND v_new_pkg_rem = 0 THEN 'expired'
            WHEN v_new_pkg_rem = 0 THEN 'exhausted'
            WHEN v_pkg.status = 'exhausted' AND v_new_pkg_rem > 0 THEN 'active'
            ELSE v_pkg.status
          END
      WHERE id = v_pkg.id;
    END IF;
  END IF;

  UPDATE public.students
  SET balance_minutes = v_new_balance
  WHERE id = p_student_id;

  INSERT INTO public.balance_movements (
    student_id, student_package_id, movement_type, delta_minutes,
    balance_after_minutes, reason, recorded_by, is_demo
  )
  VALUES (
    p_student_id,
    p_student_package_id,
    p_movement_type,
    p_delta_minutes,
    v_new_balance,
    trim(p_reason),
    auth.uid(),
    v_student.is_demo
  )
  RETURNING id INTO v_movement_id;

  RETURN jsonb_build_object(
    'movement_id', v_movement_id,
    'balance_minutes', v_new_balance
  );
END;
$$;

-- 3. Process expired packages idempotently
CREATE OR REPLACE FUNCTION public.process_expired_packages()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_student public.students%ROWTYPE;
  v_expired_count integer := 0;
  v_expired_minutes integer := 0;
  v_deduct integer;
  v_new_balance integer;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para procesar vencimientos.';
  END IF;

  FOR v_rec IN
    SELECT *
    FROM public.student_packages
    WHERE status = 'active'
      AND expires_at IS NOT NULL
      AND expires_at < current_date
    ORDER BY expires_at ASC
    FOR UPDATE
  LOOP
    SELECT * INTO v_student FROM public.students WHERE id = v_rec.student_id FOR UPDATE;
    v_deduct := LEAST(v_rec.remaining_minutes, GREATEST(0, v_student.balance_minutes));

    UPDATE public.student_packages
    SET status = 'expired', remaining_minutes = 0
    WHERE id = v_rec.id;

    IF v_deduct > 0 THEN
      v_new_balance := v_student.balance_minutes - v_deduct;
      UPDATE public.students
      SET balance_minutes = v_new_balance
      WHERE id = v_student.id;

      INSERT INTO public.balance_movements (
        student_id, student_package_id, movement_type, delta_minutes,
        balance_after_minutes, reason, recorded_by, is_demo
      )
      VALUES (
        v_student.id,
        v_rec.id,
        'expiration',
        -v_deduct,
        v_new_balance,
        'Vencimiento de paquete: ' || v_rec.package_name || ' (venció el ' || to_char(v_rec.expires_at, 'DD/MM/YYYY') || ')',
        auth.uid(),
        v_rec.is_demo
      );

      v_expired_minutes := v_expired_minutes + v_deduct;
    END IF;

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'expired_packages', v_expired_count,
    'expired_minutes', v_expired_minutes
  );
END;
$$;

-- 4. Atomic class enrollment with row-lock capacity verification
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
  v_class public.classes%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_enrolled_count integer;
  v_existing public.class_enrollments%ROWTYPE;
  v_enrollment_id uuid;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para inscribir alumnos en clases.';
  END IF;

  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada.';
  END IF;
  IF v_class.status <> 'scheduled' THEN
    RAISE EXCEPTION 'Solo se pueden inscribir alumnos en clases con estado programada.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado.';
  END IF;
  IF v_student.status <> 'active' THEN
    RAISE EXCEPTION 'El alumno debe estar activo para inscribirse en una clase.';
  END IF;

  SELECT * INTO v_existing
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id;

  IF FOUND AND v_existing.status = 'enrolled' THEN
    RAISE EXCEPTION 'El alumno ya está inscrito en esta clase.';
  END IF;

  SELECT count(*) INTO v_enrolled_count
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND status = 'enrolled';

  IF v_enrolled_count >= v_class.capacity THEN
    RAISE EXCEPTION 'La clase alcanzó su cupo máximo (% alumnos).', v_class.capacity;
  END IF;

  IF FOUND THEN
    UPDATE public.class_enrollments
    SET status = 'enrolled',
        enrolled_at = now(),
        cancelled_at = NULL,
        cancellation_reason = NULL,
        enrolled_by = auth.uid()
    WHERE id = v_existing.id
    RETURNING id INTO v_enrollment_id;
  ELSE
    INSERT INTO public.class_enrollments (
      class_id, student_id, status, enrolled_by, is_demo
    )
    VALUES (
      p_class_id, p_student_id, 'enrolled', auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_enrollment_id;
  END IF;

  RETURN jsonb_build_object(
    'enrollment_id', v_enrollment_id,
    'enrolled_count', v_enrolled_count + 1,
    'capacity', v_class.capacity
  );
END;
$$;

-- 5. Cancel class enrollment
CREATE OR REPLACE FUNCTION public.cancel_class_enrollment(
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
  v_existing public.class_enrollments%ROWTYPE;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para cancelar inscripciones.';
  END IF;

  SELECT * INTO v_existing
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inscripción no encontrada.';
  END IF;

  UPDATE public.class_enrollments
  SET status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = NULLIF(trim(p_reason), '')
  WHERE id = v_existing.id;

  RETURN jsonb_build_object('cancelled', true, 'enrollment_id', v_existing.id);
END;
$$;

-- 6. Generate recurring classes safely without duplicates or instructor overlap crashes
CREATE OR REPLACE FUNCTION public.generate_recurring_classes(
  p_rule_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rule public.class_recurrence_rules%ROWTYPE;
  v_day date;
  v_dow smallint;
  v_created integer := 0;
  v_skipped_existing integer := 0;
  v_skipped_conflicts integer := 0;
BEGIN
  IF NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para generar clases recurrentes.';
  END IF;

  SELECT * INTO v_rule FROM public.class_recurrence_rules WHERE id = p_rule_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Regla de recurrencia no encontrada.';
  END IF;

  v_day := v_rule.start_date;
  WHILE v_day <= v_rule.end_date LOOP
    v_dow := EXTRACT(DOW FROM v_day)::smallint;
    IF v_dow = ANY(v_rule.days_of_week) THEN
      IF EXISTS (
        SELECT 1 FROM public.classes
        WHERE recurrence_rule_id = v_rule.id
          AND class_date = v_day
          AND start_time = v_rule.start_time
      ) THEN
        v_skipped_existing := v_skipped_existing + 1;
      ELSIF v_rule.instructor_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.instructor_id = v_rule.instructor_id
          AND c.class_date = v_day
          AND c.status <> 'cancelled'
          AND v_rule.start_time < c.end_time
          AND v_rule.end_time > c.start_time
      ) THEN
        v_skipped_conflicts := v_skipped_conflicts + 1;
      ELSE
        INSERT INTO public.classes (
          recurrence_rule_id, title, class_date, start_time, end_time,
          instructor_id, level_code, capacity, lane_or_pool, status,
          notes, created_by, is_demo
        )
        VALUES (
          v_rule.id, v_rule.title, v_day, v_rule.start_time, v_rule.end_time,
          v_rule.instructor_id, v_rule.level_code, v_rule.capacity, v_rule.lane_or_pool, 'scheduled',
          v_rule.notes, auth.uid(), v_rule.is_demo
        )
        ON CONFLICT DO NOTHING;
        v_created := v_created + 1;
      END IF;
    END IF;
    v_day := v_day + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'created', v_created,
    'skipped_existing', v_skipped_existing,
    'skipped_conflicts', v_skipped_conflicts
  );
END;
$$;

-- 7. Atomic, idempotent attendance recording + balance deduction / correction adjustment
CREATE OR REPLACE FUNCTION public.record_attendance(
  p_class_id uuid,
  p_student_id uuid,
  p_status text,
  p_notes text DEFAULT NULL,
  p_custom_minutes integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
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
  v_target_minutes integer;
  v_prev_charged integer := 0;
  v_diff integer;
  v_new_balance integer;
  v_attendance_id uuid;
  v_remaining_to_apply integer;
  v_pkg RECORD;
  v_take integer;
  v_add integer;
  v_movement_type text;
  v_reason text;
  v_status_label text;
BEGIN
  v_role := public.current_user_role();
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Tu cuenta no tiene acceso activo al sistema.';
  END IF;

  IF p_status NOT IN ('present', 'absent', 'late', 'cancelled_on_time', 'cancelled_late', 'excused') THEN
    RAISE EXCEPTION 'Estado de asistencia no válido.';
  END IF;

  SELECT * INTO v_class FROM public.classes WHERE id = p_class_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada.';
  END IF;

  IF v_role = 'instructor' AND v_class.instructor_id IS DISTINCT FROM public.current_instructor_id() THEN
    RAISE EXCEPTION 'Solo puedes pasar lista en tus propias clases asignadas.';
  END IF;

  IF v_class.status = 'cancelled' THEN
    RAISE EXCEPTION 'No se puede registrar asistencia en una clase cancelada.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE id = 1;
  SELECT * INTO v_student FROM public.students WHERE id = p_student_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado.';
  END IF;

  SELECT id INTO v_enrollment_id
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id
  LIMIT 1;

  -- Determine target chargeable minutes from central academy_settings
  v_rule := COALESCE(v_settings.attendance_deduction_rules->p_status, '{}'::jsonb);
  v_should_deduct := COALESCE((v_rule->>'deduct')::boolean, false);
  v_percent := COALESCE((v_rule->>'percent')::numeric, CASE WHEN v_should_deduct THEN 100 ELSE 0 END);
  v_status_label := COALESCE(v_rule->>'label', p_status);

  IF p_custom_minutes IS NOT NULL AND v_role IN ('admin', 'reception') THEN
    IF p_custom_minutes < 0 THEN
      RAISE EXCEPTION 'Los minutos consumidos no pueden ser negativos.';
    END IF;
    v_target_minutes := p_custom_minutes;
  ELSIF v_should_deduct THEN
    v_target_minutes := GREATEST(0, ROUND((v_class.duration_minutes * v_percent) / 100.0)::integer);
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

  IF v_diff > 0 AND NOT v_settings.allow_negative_balance AND v_new_balance < 0 THEN
    RAISE EXCEPTION 'Saldo insuficiente para % (disponible: % min, requerido: % min). Asigna un paquete o habilita saldo negativo en Configuración.',
      v_student.full_name, v_student.balance_minutes, v_diff;
  END IF;

  IF v_has_existing THEN
    UPDATE public.attendances
    SET status = p_status,
        consumed_minutes = v_target_minutes,
        charged_minutes = v_target_minutes,
        notes = NULLIF(trim(p_notes), ''),
        recorded_by = auth.uid()
    WHERE id = v_attendance_id;
  ELSE
    INSERT INTO public.attendances (
      class_id, student_id, enrollment_id, status,
      consumed_minutes, charged_minutes, notes, recorded_by, is_demo
    )
    VALUES (
      p_class_id, p_student_id, v_enrollment_id, p_status,
      v_target_minutes, v_target_minutes, NULLIF(trim(p_notes), ''), auth.uid(), v_class.is_demo OR v_student.is_demo
    )
    RETURNING id INTO v_attendance_id;
  END IF;

  -- Only update balance & ledger if charged minutes actually changed (idempotent re-save!)
  IF v_diff <> 0 THEN
    UPDATE public.students
    SET balance_minutes = v_new_balance
    WHERE id = p_student_id;

    -- Sync FIFO student_packages remaining_minutes
    IF v_diff > 0 THEN
      v_remaining_to_apply := v_diff;
      FOR v_pkg IN
        SELECT *
        FROM public.student_packages
        WHERE student_id = p_student_id
          AND status = 'active'
          AND remaining_minutes > 0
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
        v_reason := 'Asistencia (' || v_status_label || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
      END IF;
    ELSE
      -- Refund minutes back to most recently active/exhausted package
      v_remaining_to_apply := ABS(v_diff);
      FOR v_pkg IN
        SELECT *
        FROM public.student_packages
        WHERE student_id = p_student_id
          AND status IN ('active', 'exhausted')
          AND remaining_minutes < total_minutes
          AND (expires_at IS NULL OR expires_at >= current_date)
        ORDER BY assigned_at DESC
        FOR UPDATE
      LOOP
        EXIT WHEN v_remaining_to_apply <= 0;
        v_add := LEAST(v_pkg.total_minutes - v_pkg.remaining_minutes, v_remaining_to_apply);
        UPDATE public.student_packages
        SET remaining_minutes = v_pkg.remaining_minutes + v_add,
            status = 'active'
        WHERE id = v_pkg.id;
        v_remaining_to_apply := v_remaining_to_apply - v_add;
      END LOOP;

      v_movement_type := 'refund';
      v_reason := 'Devolución por corrección de asistencia (' || v_status_label || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
    END IF;

    INSERT INTO public.balance_movements (
      student_id, attendance_id, movement_type, delta_minutes,
      balance_after_minutes, reason, recorded_by, is_demo
    )
    VALUES (
      p_student_id,
      v_attendance_id,
      v_movement_type,
      -v_diff,
      v_new_balance,
      v_reason,
      auth.uid(),
      v_class.is_demo OR v_student.is_demo
    );
  END IF;

  RETURN jsonb_build_object(
    'attendance_id', v_attendance_id,
    'charged_minutes', v_target_minutes,
    'delta_applied', -v_diff,
    'balance_minutes', v_new_balance,
    'ledger_updated', (v_diff <> 0)
  );
END;
$$;
