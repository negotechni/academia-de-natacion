-- Migration 0009: Tenant-scoped business RPCs + Superadmin governance & audit RPCs

-- Helper to insert immutable platform audit log entries inside SECURITY DEFINER functions
CREATE OR REPLACE FUNCTION public.write_platform_audit(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_target_label text,
  p_academy_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_before_data jsonb DEFAULT NULL,
  p_after_data jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_email text;
BEGIN
  SELECT email INTO v_actor_email FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.platform_audit_logs (
    actor_id, actor_email, action, target_type, target_id, target_label,
    academy_id, reason, before_data, after_data
  )
  VALUES (
    auth.uid(), v_actor_email, p_action, p_target_type, p_target_id, p_target_label,
    p_academy_id, NULLIF(trim(COALESCE(p_reason, '')), ''), p_before_data, p_after_data
  );
END;
$$;

REVOKE ALL ON FUNCTION public.write_platform_audit(text, text, text, text, uuid, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- =========================================================================
-- PART A: Tenant-Scoped Academy Business RPCs
-- =========================================================================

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
  v_academy_id uuid;
  v_pkg public.packages%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_effective_expires date;
  v_effective_price numeric(10, 2);
  v_student_package_id uuid;
  v_new_balance integer;
  v_payment_id uuid;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos activos para asignar paquetes en esta academia.';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = p_student_id AND academy_id = v_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado en esta academia.';
  END IF;

  SELECT * INTO v_pkg FROM public.packages WHERE id = p_package_id AND academy_id = v_academy_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paquete no encontrado en esta academia.';
  END IF;
  IF NOT v_pkg.is_active THEN
    RAISE EXCEPTION 'No se puede asignar un paquete inactivo.';
  END IF;

  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_academy_id;

  v_effective_expires := COALESCE(
    p_expires_at,
    CASE WHEN v_pkg.validity_days IS NOT NULL THEN current_date + v_pkg.validity_days ELSE NULL END
  );
  v_effective_price := COALESCE(p_custom_price, v_pkg.price);

  INSERT INTO public.student_packages (
    academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes,
    price, expires_at, status, notes, assigned_by, is_demo
  )
  VALUES (
    v_academy_id, p_student_id, v_pkg.id, v_pkg.name, v_pkg.total_minutes, v_pkg.total_minutes,
    v_effective_price, v_effective_expires, 'active', p_notes, auth.uid(), v_student.is_demo
  )
  RETURNING id INTO v_student_package_id;

  v_new_balance := v_student.balance_minutes + v_pkg.total_minutes;

  UPDATE public.students SET balance_minutes = v_new_balance WHERE id = p_student_id;

  INSERT INTO public.balance_movements (
    academy_id, student_id, student_package_id, movement_type, delta_minutes,
    balance_after_minutes, reason, recorded_by, is_demo
  )
  VALUES (
    v_academy_id, p_student_id, v_student_package_id, 'purchase_assignment', v_pkg.total_minutes,
    v_new_balance,
    'Asignación de paquete: ' || v_pkg.name || COALESCE(' (' || NULLIF(trim(p_notes), '') || ')', ''),
    auth.uid(), v_student.is_demo
  );

  IF p_record_payment AND v_effective_price IS NOT NULL THEN
    INSERT INTO public.payments (
      academy_id, student_id, student_package_id, amount, currency, payment_date,
      payment_method, status, reference, notes, recorded_by, is_demo
    )
    VALUES (
      v_academy_id, p_student_id, v_student_package_id, v_effective_price,
      COALESCE(v_settings.currency, 'USD'), current_date,
      COALESCE(NULLIF(trim(p_payment_method), ''), 'Efectivo'),
      COALESCE(NULLIF(trim(p_payment_status), ''), 'paid'),
      NULLIF(trim(p_payment_reference), ''), 'Pago por paquete: ' || v_pkg.name,
      auth.uid(), v_student.is_demo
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
  v_academy_id uuid;
  v_student public.students%ROWTYPE;
  v_settings public.academy_settings%ROWTYPE;
  v_new_balance integer;
  v_movement_id uuid;
  v_pkg public.student_packages%ROWTYPE;
  v_new_pkg_rem integer;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para ajustar saldos en esta academia.';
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

  SELECT * INTO v_settings FROM public.academy_settings WHERE academy_id = v_academy_id;
  SELECT * INTO v_student FROM public.students WHERE id = p_student_id AND academy_id = v_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alumno no encontrado en esta academia.';
  END IF;

  v_new_balance := v_student.balance_minutes + p_delta_minutes;
  IF NOT COALESCE(v_settings.allow_negative_balance, false) AND v_new_balance < 0 THEN
    RAISE EXCEPTION 'El ajuste dejaría al alumno con saldo negativo (% min). Habilita saldo negativo en Configuración o corrige el monto.', v_new_balance;
  END IF;

  IF p_student_package_id IS NOT NULL THEN
    SELECT * INTO v_pkg FROM public.student_packages
    WHERE id = p_student_package_id AND student_id = p_student_id AND academy_id = v_academy_id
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

  UPDATE public.students SET balance_minutes = v_new_balance WHERE id = p_student_id;

  INSERT INTO public.balance_movements (
    academy_id, student_id, student_package_id, movement_type, delta_minutes,
    balance_after_minutes, reason, recorded_by, is_demo
  )
  VALUES (
    v_academy_id, p_student_id, p_student_package_id, p_movement_type, p_delta_minutes,
    v_new_balance, trim(p_reason), auth.uid(), v_student.is_demo
  )
  RETURNING id INTO v_movement_id;

  RETURN jsonb_build_object('movement_id', v_movement_id, 'balance_minutes', v_new_balance);
END;
$$;

CREATE OR REPLACE FUNCTION public.process_expired_packages()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_rec RECORD;
  v_student public.students%ROWTYPE;
  v_expired_count integer := 0;
  v_expired_minutes integer := 0;
  v_deduct integer;
  v_new_balance integer;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para procesar vencimientos en esta academia.';
  END IF;

  FOR v_rec IN
    SELECT *
    FROM public.student_packages
    WHERE academy_id = v_academy_id
      AND status = 'active'
      AND expires_at IS NOT NULL
      AND expires_at < current_date
    ORDER BY expires_at ASC
    FOR UPDATE
  LOOP
    SELECT * INTO v_student FROM public.students WHERE id = v_rec.student_id FOR UPDATE;
    v_deduct := LEAST(v_rec.remaining_minutes, GREATEST(0, v_student.balance_minutes));

    UPDATE public.student_packages SET status = 'expired', remaining_minutes = 0 WHERE id = v_rec.id;

    IF v_deduct > 0 THEN
      v_new_balance := v_student.balance_minutes - v_deduct;
      UPDATE public.students SET balance_minutes = v_new_balance WHERE id = v_student.id;

      INSERT INTO public.balance_movements (
        academy_id, student_id, student_package_id, movement_type, delta_minutes,
        balance_after_minutes, reason, recorded_by, is_demo
      )
      VALUES (
        v_academy_id, v_student.id, v_rec.id, 'expiration', -v_deduct, v_new_balance,
        'Vencimiento de paquete: ' || v_rec.package_name || ' (venció el ' || to_char(v_rec.expires_at, 'DD/MM/YYYY') || ')',
        auth.uid(), v_rec.is_demo
      );

      v_expired_minutes := v_expired_minutes + v_deduct;
    END IF;

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_packages', v_expired_count, 'expired_minutes', v_expired_minutes);
END;
$$;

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
  IF FOUND AND v_existing.status = 'enrolled' THEN
    RAISE EXCEPTION 'El alumno ya está inscrito en esta clase.';
  END IF;

  SELECT count(*) INTO v_enrolled_count FROM public.class_enrollments WHERE class_id = p_class_id AND status = 'enrolled';
  IF v_enrolled_count >= v_class.capacity THEN
    RAISE EXCEPTION 'La clase alcanzó su cupo máximo (% alumnos).', v_class.capacity;
  END IF;

  IF FOUND THEN
    UPDATE public.class_enrollments
    SET status = 'enrolled', enrolled_at = now(), cancelled_at = NULL, cancellation_reason = NULL, enrolled_by = auth.uid()
    WHERE id = v_existing.id
    RETURNING id INTO v_enrollment_id;
  ELSE
    INSERT INTO public.class_enrollments (academy_id, class_id, student_id, status, enrolled_by, is_demo)
    VALUES (v_academy_id, p_class_id, p_student_id, 'enrolled', auth.uid(), v_class.is_demo OR v_student.is_demo)
    RETURNING id INTO v_enrollment_id;
  END IF;

  RETURN jsonb_build_object('enrollment_id', v_enrollment_id, 'enrolled_count', v_enrolled_count + 1, 'capacity', v_class.capacity);
END;
$$;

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
  v_academy_id uuid;
  v_existing public.class_enrollments%ROWTYPE;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para cancelar inscripciones en esta academia.';
  END IF;

  SELECT * INTO v_existing
  FROM public.class_enrollments
  WHERE class_id = p_class_id AND student_id = p_student_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inscripción no encontrada en esta academia.';
  END IF;

  UPDATE public.class_enrollments
  SET status = 'cancelled', cancelled_at = now(), cancellation_reason = NULLIF(trim(p_reason), '')
  WHERE id = v_existing.id;

  RETURN jsonb_build_object('cancelled', true, 'enrollment_id', v_existing.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_recurring_classes(
  p_rule_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_rule public.class_recurrence_rules%ROWTYPE;
  v_day date;
  v_dow smallint;
  v_created integer := 0;
  v_skipped_existing integer := 0;
  v_skipped_conflicts integer := 0;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para generar clases recurrentes en esta academia.';
  END IF;

  SELECT * INTO v_rule FROM public.class_recurrence_rules WHERE id = p_rule_id AND academy_id = v_academy_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Regla de recurrencia no encontrada en esta academia.';
  END IF;

  v_day := v_rule.start_date;
  WHILE v_day <= v_rule.end_date LOOP
    v_dow := EXTRACT(DOW FROM v_day)::smallint;
    IF v_dow = ANY(v_rule.days_of_week) THEN
      IF EXISTS (
        SELECT 1 FROM public.classes
        WHERE recurrence_rule_id = v_rule.id AND class_date = v_day AND start_time = v_rule.start_time
      ) THEN
        v_skipped_existing := v_skipped_existing + 1;
      ELSIF v_rule.instructor_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.academy_id = v_academy_id
          AND c.instructor_id = v_rule.instructor_id
          AND c.class_date = v_day
          AND c.status <> 'cancelled'
          AND v_rule.start_time < c.end_time
          AND v_rule.end_time > c.start_time
      ) THEN
        v_skipped_conflicts := v_skipped_conflicts + 1;
      ELSE
        INSERT INTO public.classes (
          academy_id, recurrence_rule_id, title, class_date, start_time, end_time,
          instructor_id, level_code, capacity, lane_or_pool, status, notes, created_by, is_demo
        )
        VALUES (
          v_academy_id, v_rule.id, v_rule.title, v_day, v_rule.start_time, v_rule.end_time,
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

  IF v_diff > 0 AND NOT COALESCE(v_settings.allow_negative_balance, false) AND v_new_balance < 0 THEN
    RAISE EXCEPTION 'Saldo insuficiente para % (disponible: % min, requerido: % min). Asigna un paquete o habilita saldo negativo en Configuración.',
      v_student.full_name, v_student.balance_minutes, v_diff;
  END IF;

  IF v_has_existing THEN
    UPDATE public.attendances
    SET status = p_status, consumed_minutes = v_target_minutes, charged_minutes = v_target_minutes,
        notes = NULLIF(trim(p_notes), ''), recorded_by = auth.uid()
    WHERE id = v_attendance_id;
  ELSE
    INSERT INTO public.attendances (
      academy_id, class_id, student_id, enrollment_id, status,
      consumed_minutes, charged_minutes, notes, recorded_by, is_demo
    )
    VALUES (
      v_academy_id, p_class_id, p_student_id, v_enrollment_id, p_status,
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
        v_reason := 'Asistencia (' || v_status_label || ') - ' || v_class.title || ' (' || to_char(v_class.class_date, 'DD/MM/YYYY') || ')';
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

-- Tenant-scoped demo data seed & cleanup
CREATE OR REPLACE FUNCTION public.seed_demo_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_inst1 uuid; v_inst2 uuid; v_inst3 uuid;
  v_pkg4 uuid; v_pkg8 uuid; v_pkg12 uuid; v_pkg_int uuid;
  v_stu1 uuid; v_stu2 uuid; v_stu3 uuid; v_stu4 uuid; v_stu5 uuid; v_stu6 uuid; v_stu7 uuid;
  v_cls1 uuid; v_cls2 uuid; v_cls3 uuid; v_cls4 uuid;
  v_sp1 uuid; v_sp2 uuid; v_sp3 uuid; v_sp4 uuid; v_sp5 uuid; v_sp6 uuid;
  v_att1 uuid; v_att2 uuid;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador de esta academia puede cargar datos de demostración.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE academy_id = v_academy_id AND is_demo = true) THEN
    RETURN jsonb_build_object('seeded', false, 'message', 'Ya existen datos de demostración activos en esta academia.');
  END IF;

  INSERT INTO public.instructors (academy_id, full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES (v_academy_id, 'Sofía Morales [DEMO]', 'sofia.demo@academia.local', '+505 8801-1101', ARRAY['Infantil', 'Principiante'], '{"lunes":"07:00-14:00","miercoles":"07:00-14:00","viernes":"07:00-14:00"}'::jsonb, 'Especialista infantil.', true, true)
  RETURNING id INTO v_inst1;

  INSERT INTO public.instructors (academy_id, full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES (v_academy_id, 'Carlos Mendoza [DEMO]', 'carlos.demo@academia.local', '+505 8801-1102', ARRAY['Intermedio', 'Avanzado'], '{"martes":"08:00-18:00","jueves":"08:00-18:00"}'::jsonb, 'Técnica y resistencia.', true, true)
  RETURNING id INTO v_inst2;

  INSERT INTO public.instructors (academy_id, full_name, email, phone, specialties, availability, notes, is_active, is_demo)
  VALUES (v_academy_id, 'Valeria Ríos [DEMO]', 'valeria.demo@academia.local', '+505 8801-1103', ARRAY['Competitivo'], '{"sabado":"08:00-13:00"}'::jsonb, 'Equipo juvenil.', true, true)
  RETURNING id INTO v_inst3;

  INSERT INTO public.packages (academy_id, name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES (v_academy_id, 'Paquete 4 Clases (4 hrs) [DEMO]', '1 clase por semana.', 240, 48.00, 30, true, true) RETURNING id INTO v_pkg4;
  INSERT INTO public.packages (academy_id, name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES (v_academy_id, 'Paquete 8 Clases (8 hrs) [DEMO]', 'Plan mensual recomendado.', 480, 88.00, 35, true, true) RETURNING id INTO v_pkg8;
  INSERT INTO public.packages (academy_id, name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES (v_academy_id, 'Paquete 12 Clases (12 hrs) [DEMO]', 'Plan intensivo.', 720, 120.00, 45, true, true) RETURNING id INTO v_pkg12;
  INSERT INTO public.packages (academy_id, name, description, total_minutes, price, validity_days, is_active, is_demo)
  VALUES (v_academy_id, 'Bono Libre 10 Horas [DEMO]', 'Sin vencimiento.', 600, 115.00, NULL, true, true) RETURNING id INTO v_pkg_int;

  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Mateo Vargas [DEMO]', '2018-05-14', true, 'infantil', 'active', current_date - 45, 420, auth.uid(), true) RETURNING id INTO v_stu1;
  INSERT INTO public.guardians (academy_id, student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_academy_id, v_stu1, 'Laura Vargas [DEMO]', 'Madre', '+505 8811-2201', 'laura.demo@correo.local', true, true);

  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Lucía Fernández [DEMO]', '2016-09-22', true, 'principiante', 'active', current_date - 30, 60, auth.uid(), true) RETURNING id INTO v_stu2;
  INSERT INTO public.guardians (academy_id, student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_academy_id, v_stu2, 'Roberto Fernández [DEMO]', 'Padre', '+505 8811-2202', 'roberto.demo@correo.local', true, true);

  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Diego Castillo [DEMO]', '1995-03-11', false, 'diego.demo@correo.local', '+505 8811-2203', 'intermedio', 'active', current_date - 60, 360, auth.uid(), true) RETURNING id INTO v_stu3;
  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Camila Herrera [DEMO]', '1999-11-02', false, 'camila.demo@correo.local', '+505 8811-2204', 'avanzado', 'active', current_date - 90, 60, auth.uid(), true) RETURNING id INTO v_stu4;
  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Sebastián Cruz [DEMO]', '2012-07-19', true, 'competitivo', 'active', current_date - 120, 600, auth.uid(), true) RETURNING id INTO v_stu5;
  INSERT INTO public.guardians (academy_id, student_id, full_name, relationship, phone, email, is_primary, is_demo)
  VALUES (v_academy_id, v_stu5, 'Patricia Cruz [DEMO]', 'Madre', '+505 8811-2205', 'patricia.demo@correo.local', true, true);
  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Andrea Solís [DEMO]', '1988-01-25', false, 'andrea.demo@correo.local', '+505 8811-2206', 'principiante', 'active', current_date - 20, 180, auth.uid(), true) RETURNING id INTO v_stu6;
  INSERT INTO public.students (academy_id, full_name, birth_date, is_minor, email, phone, level_code, status, enrolled_at, balance_minutes, created_by, is_demo)
  VALUES (v_academy_id, 'Jorge Navas [DEMO]', '1990-06-10', false, 'jorge.demo@correo.local', '+505 8811-2207', 'intermedio', 'inactive', current_date - 150, 0, auth.uid(), true) RETURNING id INTO v_stu7;

  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu1, v_pkg8, 'Paquete 8 Clases (8 hrs) [DEMO]', 480, 420, 88.00, now() - interval '10 days', current_date + 25, 'active', auth.uid(), true) RETURNING id INTO v_sp1;
  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu2, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 60, 48.00, now() - interval '25 days', current_date + 4, 'active', auth.uid(), true) RETURNING id INTO v_sp2;
  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu3, v_pkg8, 'Paquete 8 Clases (8 hrs) [DEMO]', 480, 360, 88.00, now() - interval '12 days', current_date + 22, 'active', auth.uid(), true) RETURNING id INTO v_sp3;
  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu4, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 60, 48.00, now() - interval '27 days', current_date + 3, 'active', auth.uid(), true) RETURNING id INTO v_sp4;
  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu5, v_pkg12, 'Paquete 12 Clases (12 hrs) [DEMO]', 720, 600, 120.00, now() - interval '8 days', current_date + 37, 'active', auth.uid(), true) RETURNING id INTO v_sp5;
  INSERT INTO public.student_packages (academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes, price, assigned_at, expires_at, status, assigned_by, is_demo)
  VALUES (v_academy_id, v_stu6, v_pkg4, 'Paquete 4 Clases (4 hrs) [DEMO]', 240, 180, 48.00, now() - interval '6 days', current_date + 24, 'active', auth.uid(), true) RETURNING id INTO v_sp6;

  INSERT INTO public.payments (academy_id, student_id, student_package_id, amount, currency, payment_date, payment_method, status, reference, notes, recorded_by, is_demo)
  VALUES
    (v_academy_id, v_stu1, v_sp1, 88.00, 'USD', current_date - 10, 'Transferencia', 'paid', 'TRF-DEMO-001', 'Pago mensual', auth.uid(), true),
    (v_academy_id, v_stu2, v_sp2, 48.00, 'USD', current_date - 25, 'Efectivo', 'paid', 'REC-DEMO-002', 'Paquete 4 clases', auth.uid(), true),
    (v_academy_id, v_stu3, v_sp3, 88.00, 'USD', current_date - 12, 'Tarjeta', 'paid', 'POS-DEMO-003', 'Pago mensual', auth.uid(), true),
    (v_academy_id, v_stu5, v_sp5, 120.00, 'USD', current_date - 8, 'Transferencia', 'paid', 'TRF-DEMO-005', 'Plan competitivo', auth.uid(), true);

  INSERT INTO public.classes (academy_id, title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, created_by, is_demo)
  VALUES (v_academy_id, 'Natación Infantil y Principiantes [DEMO]', current_date, '09:00', '10:00', v_inst1, 'principiante', 6, 'Carril 1-2', 'scheduled', auth.uid(), true) RETURNING id INTO v_cls1;
  INSERT INTO public.classes (academy_id, title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, created_by, is_demo)
  VALUES (v_academy_id, 'Técnica Intermedia y Avanzada [DEMO]', current_date, '17:00', '18:00', v_inst2, 'intermedio', 8, 'Carril 3-4', 'scheduled', auth.uid(), true) RETURNING id INTO v_cls2;
  INSERT INTO public.classes (academy_id, title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, created_by, is_demo)
  VALUES (v_academy_id, 'Entrenamiento Competitivo [DEMO]', current_date + 1, '16:30', '18:00', v_inst3, 'competitivo', 6, 'Carril 5', 'scheduled', auth.uid(), true) RETURNING id INTO v_cls3;
  INSERT INTO public.classes (academy_id, title, class_date, start_time, end_time, instructor_id, level_code, capacity, lane_or_pool, status, created_by, is_demo)
  VALUES (v_academy_id, 'Principiantes Adultos [DEMO]', current_date + 2, '07:30', '08:30', v_inst2, 'principiante', 6, 'Carril 1', 'scheduled', auth.uid(), true) RETURNING id INTO v_cls4;

  INSERT INTO public.class_enrollments (academy_id, class_id, student_id, status, enrolled_by, is_demo)
  VALUES
    (v_academy_id, v_cls1, v_stu1, 'enrolled', auth.uid(), true),
    (v_academy_id, v_cls1, v_stu2, 'enrolled', auth.uid(), true),
    (v_academy_id, v_cls1, v_stu6, 'enrolled', auth.uid(), true),
    (v_academy_id, v_cls2, v_stu3, 'enrolled', auth.uid(), true),
    (v_academy_id, v_cls2, v_stu4, 'enrolled', auth.uid(), true),
    (v_academy_id, v_cls3, v_stu5, 'enrolled', auth.uid(), true);

  INSERT INTO public.attendances (academy_id, class_id, student_id, status, consumed_minutes, charged_minutes, notes, recorded_by, is_demo)
  VALUES (v_academy_id, v_cls1, v_stu1, 'present', 60, 60, 'Excelente clase', auth.uid(), true) RETURNING id INTO v_att1;
  INSERT INTO public.attendances (academy_id, class_id, student_id, status, consumed_minutes, charged_minutes, notes, recorded_by, is_demo)
  VALUES (v_academy_id, v_cls1, v_stu2, 'late', 60, 60, 'Llegó 10 min tarde', auth.uid(), true) RETURNING id INTO v_att2;

  INSERT INTO public.balance_movements (academy_id, student_id, student_package_id, attendance_id, movement_type, delta_minutes, balance_after_minutes, reason, recorded_by, is_demo)
  VALUES
    (v_academy_id, v_stu1, v_sp1, NULL, 'purchase_assignment', 480, 480, 'Asignación paquete [DEMO]', auth.uid(), true),
    (v_academy_id, v_stu1, v_sp1, v_att1, 'consumption', -60, 420, 'Asistencia (Presente) [DEMO]', auth.uid(), true),
    (v_academy_id, v_stu2, v_sp2, NULL, 'purchase_assignment', 240, 240, 'Asignación paquete [DEMO]', auth.uid(), true),
    (v_academy_id, v_stu2, v_sp2, v_att2, 'consumption', -60, 60, 'Asistencia (Tarde) [DEMO]', auth.uid(), true);

  RETURN jsonb_build_object('seeded', true, 'message', 'Datos de demostración cargados para esta academia.');
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_demo_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo un administrador de esta academia puede limpiar los datos de demostración.';
  END IF;

  PERFORM set_config('app.allow_demo_cleanup', 'true', true);

  DELETE FROM public.balance_movements WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.attendances WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.class_enrollments WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.payments WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.student_packages WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.classes WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.class_recurrence_rules WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.guardians WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.students WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.packages WHERE academy_id = v_academy_id AND is_demo = true;
  DELETE FROM public.instructors WHERE academy_id = v_academy_id AND is_demo = true;

  RETURN jsonb_build_object('cleared', true, 'message', 'Datos de demostración de esta academia eliminados sin afectar registros reales.');
END;
$$;

-- =========================================================================
-- PART B: User & Academy Admin Utility RPCs
-- =========================================================================

CREATE OR REPLACE FUNCTION public.switch_active_academy(p_academy_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.academy_memberships m
    JOIN public.academies a ON a.id = m.academy_id
    WHERE m.profile_id = auth.uid()
      AND m.academy_id = p_academy_id
      AND m.status = 'active'
      AND a.status = 'active'
  ) THEN
    RAISE EXCEPTION 'No tienes una membresía activa en esa academia o la academia no está activa.';
  END IF;

  UPDATE public.profiles SET active_academy_id = p_academy_id WHERE id = auth.uid();
  RETURN jsonb_build_object('active_academy_id', p_academy_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_password_change()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida.';
  END IF;

  PERFORM set_config('app.allow_password_clear', 'true', true);

  UPDATE public.profiles
  SET must_change_password = false
  WHERE id = auth.uid()
  RETURNING email INTO v_email;

  PERFORM public.write_platform_audit(
    'password.changed', 'security', auth.uid()::text, v_email,
    NULL, 'Usuario completó el cambio obligatorio de contraseña.', NULL, NULL
  );

  RETURN jsonb_build_object('updated', true);
END;
$$;

-- Academy Admin manages members strictly within their own academy
CREATE OR REPLACE FUNCTION public.academy_admin_update_member(
  p_membership_id uuid,
  p_role text,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_before public.academy_memberships%ROWTYPE;
  v_target_email text;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Solo el administrador de esta academia puede gestionar sus usuarios.';
  END IF;

  IF p_role NOT IN ('admin', 'reception', 'instructor') THEN
    RAISE EXCEPTION 'Rol de academia inválido.';
  END IF;
  IF p_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Estado de membresía inválido.';
  END IF;

  SELECT * INTO v_before
  FROM public.academy_memberships
  WHERE id = p_membership_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membresía no encontrada en tu academia.';
  END IF;

  UPDATE public.academy_memberships
  SET role = p_role,
      status = p_status,
      revoked_at = CASE WHEN p_status = 'revoked' THEN now() ELSE NULL END
  WHERE id = p_membership_id;

  SELECT email INTO v_target_email FROM public.profiles WHERE id = v_before.profile_id;

  PERFORM public.write_platform_audit(
    'membership.updated_by_academy_admin', 'membership', p_membership_id::text, v_target_email,
    v_academy_id, 'Actualización de rol/estado desde panel de academia.',
    jsonb_build_object('role', v_before.role, 'status', v_before.status),
    jsonb_build_object('role', p_role, 'status', p_status)
  );

  RETURN jsonb_build_object('updated', true);
END;
$$;

-- =========================================================================
-- PART C: Global Superadmin Governance RPCs (strictly is_superadmin())
-- =========================================================================

CREATE OR REPLACE FUNCTION public.superadmin_create_academy(
  p_name text,
  p_slug text,
  p_contact_email text DEFAULT '',
  p_contact_phone text DEFAULT '',
  p_address text DEFAULT '',
  p_timezone text DEFAULT 'America/Mexico_City',
  p_currency text DEFAULT 'USD',
  p_notes text DEFAULT NULL,
  p_initial_admin_email text DEFAULT NULL,
  p_initial_admin_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_clean_slug text;
  v_admin_email text;
  v_existing_profile uuid;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  v_clean_slug := lower(regexp_replace(trim(p_slug), '[^a-z0-9-]+', '-', 'g'));
  IF length(trim(p_name)) < 2 OR length(v_clean_slug) < 2 THEN
    RAISE EXCEPTION 'Nombre y slug válido de academia son obligatorios.';
  END IF;

  INSERT INTO public.academies (
    name, slug, contact_email, contact_phone, address, timezone, currency, status, notes, created_by
  )
  VALUES (
    trim(p_name), v_clean_slug, COALESCE(trim(p_contact_email), ''), COALESCE(trim(p_contact_phone), ''),
    COALESCE(trim(p_address), ''), COALESCE(NULLIF(trim(p_timezone), ''), 'America/Mexico_City'),
    upper(COALESCE(NULLIF(trim(p_currency), ''), 'USD')), 'active', NULLIF(trim(COALESCE(p_notes, '')), ''), auth.uid()
  )
  RETURNING id INTO v_academy_id;

  PERFORM public.write_platform_audit(
    'academy.created', 'academy', v_academy_id::text, trim(p_name), v_academy_id,
    'Creación de nueva academia.',
    NULL,
    jsonb_build_object('name', trim(p_name), 'slug', v_clean_slug, 'currency', upper(p_currency), 'timezone', p_timezone)
  );

  v_admin_email := lower(trim(COALESCE(p_initial_admin_email, '')));
  IF v_admin_email <> '' THEN
    SELECT id INTO v_existing_profile FROM public.profiles WHERE lower(email) = v_admin_email LIMIT 1;
    IF v_existing_profile IS NOT NULL THEN
      INSERT INTO public.academy_memberships (academy_id, profile_id, role, status, invited_by)
      VALUES (v_academy_id, v_existing_profile, 'admin', 'active', auth.uid())
      ON CONFLICT (academy_id, profile_id) DO UPDATE SET role = 'admin', status = 'active', revoked_at = NULL;

      UPDATE public.profiles
      SET active_academy_id = COALESCE(active_academy_id, v_academy_id), is_active = true
      WHERE id = v_existing_profile;

      PERFORM public.write_platform_audit(
        'membership.created', 'membership', v_existing_profile::text, v_admin_email, v_academy_id,
        'Asignación de administrador inicial al crear la academia.',
        NULL, jsonb_build_object('role', 'admin', 'status', 'active')
      );
    ELSE
      INSERT INTO public.academy_invitations (academy_id, email, full_name, role, status, invited_by)
      VALUES (v_academy_id, v_admin_email, NULLIF(trim(COALESCE(p_initial_admin_name, '')), ''), 'admin', 'pending', auth.uid());

      PERFORM public.write_platform_audit(
        'invitation.created', 'invitation', v_admin_email, v_admin_email, v_academy_id,
        'Invitación de administrador inicial al crear la academia.',
        NULL, jsonb_build_object('role', 'admin', 'email', v_admin_email)
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('academy_id', v_academy_id, 'slug', v_clean_slug);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_update_academy(
  p_academy_id uuid,
  p_name text,
  p_contact_email text DEFAULT '',
  p_contact_phone text DEFAULT '',
  p_address text DEFAULT '',
  p_timezone text DEFAULT 'America/Mexico_City',
  p_currency text DEFAULT 'USD',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.academies%ROWTYPE;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  SELECT * INTO v_before FROM public.academies WHERE id = p_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academia no encontrada.';
  END IF;

  UPDATE public.academies
  SET name = trim(p_name),
      contact_email = COALESCE(trim(p_contact_email), ''),
      contact_phone = COALESCE(trim(p_contact_phone), ''),
      address = COALESCE(trim(p_address), ''),
      timezone = COALESCE(NULLIF(trim(p_timezone), ''), v_before.timezone),
      currency = upper(COALESCE(NULLIF(trim(p_currency), ''), v_before.currency)),
      notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE id = p_academy_id;

  UPDATE public.academy_settings
  SET academy_name = trim(p_name),
      academy_email = COALESCE(trim(p_contact_email), ''),
      academy_phone = COALESCE(trim(p_contact_phone), ''),
      academy_address = COALESCE(trim(p_address), ''),
      timezone = COALESCE(NULLIF(trim(p_timezone), ''), timezone),
      currency = upper(COALESCE(NULLIF(trim(p_currency), ''), currency))
  WHERE academy_id = p_academy_id;

  PERFORM public.write_platform_audit(
    'academy.updated', 'academy', p_academy_id::text, trim(p_name), p_academy_id,
    'Actualización de datos generales de academia.',
    jsonb_build_object('name', v_before.name, 'currency', v_before.currency, 'timezone', v_before.timezone),
    jsonb_build_object('name', trim(p_name), 'currency', upper(p_currency), 'timezone', p_timezone)
  );

  RETURN jsonb_build_object('updated', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_set_academy_status(
  p_academy_id uuid,
  p_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.academies%ROWTYPE;
  v_action text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  IF p_status NOT IN ('active', 'suspended', 'archived') THEN
    RAISE EXCEPTION 'Estado de academia no válido.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes especificar un motivo para auditoría (mínimo 3 caracteres).';
  END IF;

  SELECT * INTO v_before FROM public.academies WHERE id = p_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academia no encontrada.';
  END IF;

  UPDATE public.academies
  SET status = p_status,
      suspended_reason = CASE WHEN p_status = 'suspended' THEN trim(p_reason) ELSE NULL END,
      suspended_at = CASE WHEN p_status = 'suspended' THEN now() ELSE NULL END,
      archived_at = CASE WHEN p_status = 'archived' THEN now() ELSE NULL END
  WHERE id = p_academy_id;

  v_action := CASE
    WHEN p_status = 'active' THEN 'academy.reactivated'
    WHEN p_status = 'suspended' THEN 'academy.suspended'
    ELSE 'academy.archived'
  END;

  PERFORM public.write_platform_audit(
    v_action, 'academy', p_academy_id::text, v_before.name, p_academy_id,
    trim(p_reason),
    jsonb_build_object('status', v_before.status),
    jsonb_build_object('status', p_status)
  );

  RETURN jsonb_build_object('status', p_status);
END;
$$;

-- Safe physical delete ONLY if the academy has zero operational history
CREATE OR REPLACE FUNCTION public.superadmin_delete_empty_academy(
  p_academy_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy public.academies%ROWTYPE;
  v_has_history boolean;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes especificar un motivo para auditoría.';
  END IF;

  SELECT * INTO v_academy FROM public.academies WHERE id = p_academy_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academia no encontrada.';
  END IF;

  v_has_history := EXISTS (SELECT 1 FROM public.students WHERE academy_id = p_academy_id)
    OR EXISTS (SELECT 1 FROM public.classes WHERE academy_id = p_academy_id)
    OR EXISTS (SELECT 1 FROM public.payments WHERE academy_id = p_academy_id)
    OR EXISTS (SELECT 1 FROM public.balance_movements WHERE academy_id = p_academy_id)
    OR EXISTS (SELECT 1 FROM public.instructors WHERE academy_id = p_academy_id);

  IF v_has_history THEN
    RAISE EXCEPTION 'Esta academia tiene datos históricos (alumnos, clases, instructores o pagos). Usa "Archivar" (eliminación lógica) para preservar la integridad del historial.';
  END IF;

  PERFORM public.write_platform_audit(
    'academy.deleted_physically', 'academy', p_academy_id::text, v_academy.name, NULL,
    trim(p_reason),
    jsonb_build_object('name', v_academy.name, 'slug', v_academy.slug, 'status', v_academy.status),
    NULL
  );

  DELETE FROM public.academy_invitations WHERE academy_id = p_academy_id;
  DELETE FROM public.academy_memberships WHERE academy_id = p_academy_id;
  DELETE FROM public.packages WHERE academy_id = p_academy_id;
  DELETE FROM public.academy_settings WHERE academy_id = p_academy_id;
  DELETE FROM public.academies WHERE id = p_academy_id;

  RETURN jsonb_build_object('deleted', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_upsert_membership(
  p_academy_id uuid,
  p_profile_id uuid,
  p_role text,
  p_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.academy_memberships%ROWTYPE;
  v_found boolean := false;
  v_email text;
  v_membership_id uuid;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  IF p_role NOT IN ('admin', 'reception', 'instructor') THEN
    RAISE EXCEPTION 'Rol de academia inválido.';
  END IF;
  IF p_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Estado de membresía inválido.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Indica un motivo para auditoría (mínimo 3 caracteres).';
  END IF;

  SELECT email INTO v_email FROM public.profiles WHERE id = p_profile_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil de usuario no encontrado.';
  END IF;

  SELECT * INTO v_before
  FROM public.academy_memberships
  WHERE academy_id = p_academy_id AND profile_id = p_profile_id
  FOR UPDATE;
  v_found := FOUND;

  IF v_found THEN
    UPDATE public.academy_memberships
    SET role = p_role,
        status = p_status,
        revoked_at = CASE WHEN p_status = 'revoked' THEN now() ELSE NULL END
    WHERE id = v_before.id
    RETURNING id INTO v_membership_id;
  ELSE
    INSERT INTO public.academy_memberships (academy_id, profile_id, role, status, invited_by)
    VALUES (p_academy_id, p_profile_id, p_role, p_status, auth.uid())
    RETURNING id INTO v_membership_id;
  END IF;

  IF p_status = 'active' THEN
    UPDATE public.profiles
    SET active_academy_id = COALESCE(active_academy_id, p_academy_id), is_active = true
    WHERE id = p_profile_id;
  END IF;

  PERFORM public.write_platform_audit(
    CASE WHEN v_found THEN 'membership.updated' ELSE 'membership.created' END,
    'membership', v_membership_id::text, v_email, p_academy_id, trim(p_reason),
    CASE WHEN v_found THEN jsonb_build_object('role', v_before.role, 'status', v_before.status) ELSE NULL END,
    jsonb_build_object('role', p_role, 'status', p_status)
  );

  RETURN jsonb_build_object('membership_id', v_membership_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_set_user_platform_status(
  p_profile_id uuid,
  p_platform_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.profiles%ROWTYPE;
  v_orphan_academy text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;
  IF p_platform_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'Estado de usuario inválido.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes especificar un motivo para auditoría.';
  END IF;

  SELECT * INTO v_before FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado.';
  END IF;

  -- Prevent leaving an active academy without any active admin when suspending a user globally
  IF p_platform_status = 'suspended' THEN
    SELECT a.name INTO v_orphan_academy
    FROM public.academy_memberships m
    JOIN public.academies a ON a.id = m.academy_id AND a.status = 'active'
    WHERE m.profile_id = p_profile_id
      AND m.role = 'admin'
      AND m.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM public.academy_memberships m2
        JOIN public.profiles p2 ON p2.id = m2.profile_id
        WHERE m2.academy_id = m.academy_id
          AND m2.profile_id <> p_profile_id
          AND m2.role = 'admin'
          AND m2.status = 'active'
          AND p2.platform_status = 'active'
      )
    LIMIT 1;

    IF v_orphan_academy IS NOT NULL THEN
      RAISE EXCEPTION 'No se puede suspender a este usuario porque es el único administrador activo de la academia "%". Asigna otro administrador primero.', v_orphan_academy;
    END IF;
  END IF;

  UPDATE public.profiles
  SET platform_status = p_platform_status,
      is_active = (p_platform_status = 'active'),
      session_revoked_at = CASE WHEN p_platform_status = 'suspended' THEN now() ELSE session_revoked_at END
  WHERE id = p_profile_id;

  PERFORM public.write_platform_audit(
    CASE WHEN p_platform_status = 'suspended' THEN 'user.suspended' ELSE 'user.reactivated' END,
    'user', p_profile_id::text, v_before.email, NULL, trim(p_reason),
    jsonb_build_object('platform_status', v_before.platform_status),
    jsonb_build_object('platform_status', p_platform_status)
  );

  RETURN jsonb_build_object('platform_status', p_platform_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_revoke_user_sessions(
  p_profile_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes especificar un motivo para revocar sesiones.';
  END IF;

  UPDATE public.profiles
  SET session_revoked_at = now()
  WHERE id = p_profile_id
  RETURNING email INTO v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado.';
  END IF;

  PERFORM public.write_platform_audit(
    'user.sessions_revoked', 'security', p_profile_id::text, v_email, NULL, trim(p_reason),
    NULL, jsonb_build_object('session_revoked_at', now())
  );

  RETURN jsonb_build_object('revoked', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_create_invitation(
  p_academy_id uuid,
  p_email text,
  p_full_name text,
  p_role text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email text;
  v_existing_profile uuid;
  v_inv_id uuid;
  v_can_invite boolean;
BEGIN
  v_clean_email := lower(trim(p_email));
  IF v_clean_email = '' OR position('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Correo electrónico inválido.';
  END IF;
  IF p_role NOT IN ('admin', 'reception', 'instructor') THEN
    RAISE EXCEPTION 'Rol inválido.';
  END IF;

  v_can_invite := public.is_superadmin() OR (p_academy_id = public.current_academy_id() AND public.is_admin());
  IF NOT v_can_invite THEN
    RAISE EXCEPTION 'No tienes permisos para invitar usuarios a esta academia.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.academies WHERE id = p_academy_id AND status <> 'archived') THEN
    RAISE EXCEPTION 'Academia no encontrada o archivada.';
  END IF;

  -- If profile already exists, assign/reactivate membership immediately
  SELECT id INTO v_existing_profile FROM public.profiles WHERE lower(email) = v_clean_email LIMIT 1;
  IF v_existing_profile IS NOT NULL THEN
    INSERT INTO public.academy_memberships (academy_id, profile_id, role, status, invited_by)
    VALUES (p_academy_id, v_existing_profile, p_role, 'active', auth.uid())
    ON CONFLICT (academy_id, profile_id) DO UPDATE SET role = EXCLUDED.role, status = 'active', revoked_at = NULL;

    UPDATE public.profiles
    SET active_academy_id = COALESCE(active_academy_id, p_academy_id), is_active = true
    WHERE id = v_existing_profile;

    PERFORM public.write_platform_audit(
      'membership.created', 'membership', v_existing_profile::text, v_clean_email, p_academy_id,
      COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Usuario existente asignado a academia.'),
      NULL, jsonb_build_object('email', v_clean_email, 'role', p_role)
    );

    RETURN jsonb_build_object('mode', 'assigned_existing', 'profile_id', v_existing_profile);
  END IF;

  -- Upsert pending invitation
  UPDATE public.academy_invitations
  SET role = p_role, full_name = NULLIF(trim(COALESCE(p_full_name, '')), ''), expires_at = now() + interval '14 days', invited_by = auth.uid()
  WHERE academy_id = p_academy_id AND lower(email) = v_clean_email AND status = 'pending'
  RETURNING id INTO v_inv_id;

  IF v_inv_id IS NULL THEN
    INSERT INTO public.academy_invitations (academy_id, email, full_name, role, status, invited_by)
    VALUES (p_academy_id, v_clean_email, NULLIF(trim(COALESCE(p_full_name, '')), ''), p_role, 'pending', auth.uid())
    RETURNING id INTO v_inv_id;
  END IF;

  PERFORM public.write_platform_audit(
    'invitation.created', 'invitation', v_inv_id::text, v_clean_email, p_academy_id,
    COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Invitación creada para nuevo usuario.'),
    NULL, jsonb_build_object('email', v_clean_email, 'role', p_role)
  );

  RETURN jsonb_build_object('mode', 'invited', 'invitation_id', v_inv_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_revoke_invitation(
  p_invitation_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.academy_invitations%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM public.academy_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitación no encontrada.';
  END IF;

  IF NOT (public.is_superadmin() OR (v_inv.academy_id = public.current_academy_id() AND public.is_admin())) THEN
    RAISE EXCEPTION 'No tienes permisos para revocar esta invitación.';
  END IF;

  UPDATE public.academy_invitations SET status = 'revoked' WHERE id = p_invitation_id;

  PERFORM public.write_platform_audit(
    'invitation.revoked', 'invitation', p_invitation_id::text, v_inv.email, v_inv.academy_id,
    COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Invitación revocada.'),
    jsonb_build_object('status', v_inv.status, 'role', v_inv.role),
    jsonb_build_object('status', 'revoked')
  );

  RETURN jsonb_build_object('revoked', true);
END;
$$;

-- Harden EXECUTE grants on all new RPCs (authenticated only)
REVOKE ALL ON FUNCTION public.switch_active_academy(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_active_academy(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_password_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_password_change() TO authenticated;

REVOKE ALL ON FUNCTION public.academy_admin_update_member(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_admin_update_member(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_create_academy(text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_create_academy(text, text, text, text, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_update_academy(uuid, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_update_academy(uuid, text, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_set_academy_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_set_academy_status(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_delete_empty_academy(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_delete_empty_academy(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_upsert_membership(uuid, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_upsert_membership(uuid, uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_set_user_platform_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_set_user_platform_status(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_revoke_user_sessions(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_revoke_user_sessions(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_create_invitation(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_create_invitation(uuid, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.superadmin_revoke_invitation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_revoke_invitation(uuid, text) TO authenticated;

-- Aggregated platform metrics per academy for superadmin dashboard (no operational PII leaked)
CREATE OR REPLACE FUNCTION public.superadmin_academy_stats()
RETURNS TABLE (
  academy_id uuid,
  active_admins bigint,
  active_members bigint,
  pending_invitations bigint,
  active_students bigint,
  total_classes bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido únicamente al superadministrador global.';
  END IF;

  RETURN QUERY
  SELECT
    a.id AS academy_id,
    (SELECT count(*) FROM public.academy_memberships m JOIN public.profiles p ON p.id = m.profile_id WHERE m.academy_id = a.id AND m.role = 'admin' AND m.status = 'active' AND p.platform_status = 'active') AS active_admins,
    (SELECT count(*) FROM public.academy_memberships m WHERE m.academy_id = a.id AND m.status = 'active') AS active_members,
    (SELECT count(*) FROM public.academy_invitations i WHERE i.academy_id = a.id AND i.status = 'pending' AND i.expires_at > now()) AS pending_invitations,
    (SELECT count(*) FROM public.students s WHERE s.academy_id = a.id AND s.status = 'active') AS active_students,
    (SELECT count(*) FROM public.classes c WHERE c.academy_id = a.id AND c.status <> 'cancelled') AS total_classes
  FROM public.academies a;
END;
$$;

REVOKE ALL ON FUNCTION public.superadmin_academy_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_academy_stats() TO authenticated;
