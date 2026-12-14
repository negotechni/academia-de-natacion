-- Migration 0017: QA Hardening (Stages 1, 3 & 6)
-- 1. Enforce session_revoked_at against JWT iat directly inside Supabase RLS helpers.
-- 2. Block direct mutation of students.balance_minutes outside audited ledger RPCs.
-- 3. Add 'failed' payment status, 'pending_payment' package hold (never activates until paid),
--    duplicate payment reference protection, and atomic idempotent update_payment_status() RPC.

-- =========================================================================
-- 1) SESSION REVOCATION ENFORCEMENT AT DATABASE / RLS LAYER (STAGE 1)
-- =========================================================================
CREATE OR REPLACE FUNCTION public.is_session_not_revoked(p_revoked_at timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_revoked_at IS NULL THEN true
    WHEN NULLIF(auth.jwt()->>'iat', '') IS NULL THEN false
    ELSE to_timestamp((auth.jwt()->>'iat')::double precision) >= (p_revoked_at - interval '2 seconds')
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_superadmin = true
      AND p.platform_status = 'active'
      AND public.is_session_not_revoked(p.session_revoked_at)
  );
$$;

CREATE OR REPLACE FUNCTION public.current_academy_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT m.academy_id
      FROM public.profiles p
      JOIN public.academy_memberships m
        ON m.profile_id = p.id
       AND m.academy_id = p.active_academy_id
       AND m.status = 'active'
      JOIN public.academies a
        ON a.id = m.academy_id
       AND a.status = 'active'
      WHERE p.id = auth.uid()
        AND p.platform_status = 'active'
        AND public.is_session_not_revoked(p.session_revoked_at)
      LIMIT 1
    ),
    (
      SELECT m.academy_id
      FROM public.profiles p
      JOIN public.academy_memberships m
        ON m.profile_id = p.id
       AND m.status = 'active'
      JOIN public.academies a
        ON a.id = m.academy_id
       AND a.status = 'active'
      WHERE p.id = auth.uid()
        AND p.platform_status = 'active'
        AND public.is_session_not_revoked(p.session_revoked_at)
      ORDER BY m.created_at ASC
      LIMIT 1
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.role
  FROM public.profiles p
  JOIN public.academy_memberships m
    ON m.profile_id = p.id
   AND m.academy_id = public.current_academy_id()
   AND m.status = 'active'
  JOIN public.academies a
    ON a.id = m.academy_id
   AND a.status = 'active'
  WHERE p.id = auth.uid()
    AND p.platform_status = 'active'
    AND public.is_session_not_revoked(p.session_revoked_at)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_linked_client_of_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.client_student_links l
    JOIN public.profiles p ON p.id = l.profile_id
    JOIN public.academies a ON a.id = l.academy_id
    WHERE l.profile_id = auth.uid()
      AND l.student_id = p_student_id
      AND l.status = 'active'
      AND p.platform_status = 'active'
      AND public.is_session_not_revoked(p.session_revoked_at)
      AND a.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.client_active_academy_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT l.academy_id
  FROM public.client_student_links l
  JOIN public.profiles p ON p.id = l.profile_id
  JOIN public.academies a ON a.id = l.academy_id
  WHERE l.profile_id = auth.uid()
    AND l.status = 'active'
    AND p.platform_status = 'active'
    AND public.is_session_not_revoked(p.session_revoked_at)
    AND a.status = 'active';
$$;

-- =========================================================================
-- 2) GUARD AGAINST DIRECT students.balance_minutes TAMPERING (STAGE 3)
-- =========================================================================
CREATE OR REPLACE FUNCTION public.guard_student_balance_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.balance_minutes, 0) <> 0
       AND NOT COALESCE(NEW.is_demo, false)
       AND COALESCE(current_setting('app.allow_balance_mutation', true), '') <> 'true' THEN
      RAISE EXCEPTION 'El saldo inicial de un alumno debe iniciar en 0 y acreditarse únicamente mediante paquetes o movimientos registrados.';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.balance_minutes IS DISTINCT FROM OLD.balance_minutes THEN
    IF COALESCE(current_setting('app.allow_balance_mutation', true), '') <> 'true' THEN
      RAISE EXCEPTION 'El saldo de clases no puede modificarse directamente. Usa asignación de paquetes, ajustes auditados o registro de asistencia.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_student_balance_mutation ON public.students;
CREATE TRIGGER trg_guard_student_balance_mutation
  BEFORE INSERT OR UPDATE OF balance_minutes ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_balance_mutation();

-- =========================================================================
-- 3) PAYMENTS & PACKAGE ACTIVATION HARDENING (STAGE 6)
-- =========================================================================
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.payments DROP CONSTRAINT %I', v_conname);
  END LOOP;

  FOR v_conname IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.student_packages'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.student_packages DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('paid', 'pending', 'failed', 'cancelled', 'refunded'));

ALTER TABLE public.student_packages
  ADD CONSTRAINT student_packages_status_check
  CHECK (status IN ('pending_payment', 'active', 'exhausted', 'expired', 'cancelled'));

-- Prevent duplicate active payment references within the same academy
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_academy_reference
  ON public.payments (academy_id, lower(trim(reference)))
  WHERE reference IS NOT NULL AND length(trim(reference)) > 0 AND status NOT IN ('cancelled', 'failed');

-- Update assign_package_to_student(): never activate package or credit balance while payment is 'pending'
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
  v_effective_pay_status text;
  v_clean_ref text;
  v_student_package_id uuid;
  v_new_balance integer;
  v_payment_id uuid;
  v_activate_now boolean;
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
  v_effective_pay_status := COALESCE(NULLIF(trim(COALESCE(p_payment_status, '')), ''), 'paid');
  v_clean_ref := NULLIF(trim(COALESCE(p_payment_reference, '')), '');

  IF p_record_payment AND v_effective_price IS NOT NULL THEN
    IF v_effective_pay_status NOT IN ('paid', 'pending') THEN
      RAISE EXCEPTION 'Solo se puede asignar un paquete con pago "Pagado" o "Pendiente".';
    END IF;
    IF v_clean_ref IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.payments
      WHERE academy_id = v_academy_id
        AND lower(trim(reference)) = lower(v_clean_ref)
        AND status NOT IN ('cancelled', 'failed')
    ) THEN
      RAISE EXCEPTION 'Ya existe un pago registrado con la referencia "%". Evita cargos o paquetes duplicados.', v_clean_ref;
    END IF;
  END IF;

  -- Activate immediately ONLY if no payment is pending confirmation
  v_activate_now := NOT (p_record_payment AND v_effective_price IS NOT NULL AND v_effective_pay_status = 'pending');

  INSERT INTO public.student_packages (
    academy_id, student_id, package_id, package_name, total_minutes, remaining_minutes,
    price, expires_at, status, notes, assigned_by, is_demo
  )
  VALUES (
    v_academy_id, p_student_id, v_pkg.id, v_pkg.name, v_pkg.total_minutes,
    CASE WHEN v_activate_now THEN v_pkg.total_minutes ELSE 0 END,
    v_effective_price, v_effective_expires,
    CASE WHEN v_activate_now THEN 'active' ELSE 'pending_payment' END,
    p_notes, auth.uid(), v_student.is_demo
  )
  RETURNING id INTO v_student_package_id;

  v_new_balance := v_student.balance_minutes;

  IF v_activate_now THEN
    v_new_balance := v_student.balance_minutes + v_pkg.total_minutes;
    PERFORM set_config('app.allow_balance_mutation', 'true', true);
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
  END IF;

  IF p_record_payment AND v_effective_price IS NOT NULL THEN
    INSERT INTO public.payments (
      academy_id, student_id, student_package_id, amount, currency, payment_date,
      payment_method, status, reference, notes, recorded_by, is_demo
    )
    VALUES (
      v_academy_id, p_student_id, v_student_package_id, v_effective_price,
      COALESCE(v_settings.currency, 'USD'), current_date,
      COALESCE(NULLIF(trim(p_payment_method), ''), 'Efectivo'),
      v_effective_pay_status,
      v_clean_ref, 'Pago por paquete: ' || v_pkg.name,
      auth.uid(), v_student.is_demo
    )
    RETURNING id INTO v_payment_id;
  END IF;

  RETURN jsonb_build_object(
    'student_package_id', v_student_package_id,
    'payment_id', v_payment_id,
    'activated', v_activate_now,
    'balance_minutes', v_new_balance
  );
END;
$$;

-- Atomic idempotent payment status transition (activates pending_payment package ONLY upon confirmation)
CREATE OR REPLACE FUNCTION public.update_payment_status(
  p_payment_id uuid,
  p_new_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_id uuid;
  v_pay public.payments%ROWTYPE;
  v_sp public.student_packages%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_new_balance integer;
  v_activated boolean := false;
BEGIN
  v_academy_id := public.current_academy_id();
  IF v_academy_id IS NULL OR NOT public.is_admin_or_reception() THEN
    RAISE EXCEPTION 'No tienes permisos para actualizar pagos en esta academia.';
  END IF;

  IF p_new_status NOT IN ('paid', 'pending', 'failed', 'cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Estado de pago no válido.';
  END IF;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id AND academy_id = v_academy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pago no encontrado en esta academia.';
  END IF;

  -- Idempotent no-op if already in target status
  IF v_pay.status = p_new_status THEN
    SELECT balance_minutes INTO v_new_balance FROM public.students WHERE id = v_pay.student_id;
    RETURN jsonb_build_object(
      'payment_id', v_pay.id,
      'status', v_pay.status,
      'package_activated', false,
      'balance_minutes', v_new_balance
    );
  END IF;

  UPDATE public.payments
  SET status = p_new_status
  WHERE id = v_pay.id;

  SELECT * INTO v_student FROM public.students WHERE id = v_pay.student_id FOR UPDATE;
  v_new_balance := v_student.balance_minutes;

  IF v_pay.student_package_id IS NOT NULL THEN
    SELECT * INTO v_sp
    FROM public.student_packages
    WHERE id = v_pay.student_package_id AND academy_id = v_academy_id
    FOR UPDATE;

    IF FOUND AND v_sp.status = 'pending_payment' THEN
      IF p_new_status = 'paid' THEN
        -- Atomically activate package and credit balance ONCE
        UPDATE public.student_packages
        SET status = 'active',
            remaining_minutes = v_sp.total_minutes
        WHERE id = v_sp.id;

        v_new_balance := v_student.balance_minutes + v_sp.total_minutes;
        PERFORM set_config('app.allow_balance_mutation', 'true', true);
        UPDATE public.students SET balance_minutes = v_new_balance WHERE id = v_student.id;

        INSERT INTO public.balance_movements (
          academy_id, student_id, student_package_id, movement_type, delta_minutes,
          balance_after_minutes, reason, recorded_by, is_demo
        )
        VALUES (
          v_academy_id, v_student.id, v_sp.id, 'purchase_assignment', v_sp.total_minutes,
          v_new_balance,
          'Activación de paquete tras confirmación de pago: ' || v_sp.package_name ||
            COALESCE(' (Ref: ' || v_pay.reference || ')', ''),
          auth.uid(), v_student.is_demo
        );
        v_activated := true;
      ELSIF p_new_status IN ('failed', 'cancelled') THEN
        UPDATE public.student_packages
        SET status = 'cancelled', remaining_minutes = 0
        WHERE id = v_sp.id;
      END IF;
    END IF;
  END IF;

  PERFORM public.write_platform_audit(
    'payment.status_updated', 'payment', v_pay.id::text, COALESCE(v_pay.reference, v_pay.id::text), v_academy_id,
    'Estado de pago actualizado de ' || v_pay.status || ' a ' || p_new_status,
    jsonb_build_object('status', v_pay.status),
    jsonb_build_object('status', p_new_status, 'package_activated', v_activated)
  );

  RETURN jsonb_build_object(
    'payment_id', v_pay.id,
    'status', p_new_status,
    'package_activated', v_activated,
    'balance_minutes', v_new_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_payment_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payment_status(uuid, text) TO authenticated;

-- =========================================================================
-- 4) SET app.allow_balance_mutation INSIDE ALL OTHER AUTHORIZED LEDGER RPCs
-- =========================================================================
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

  PERFORM set_config('app.allow_balance_mutation', 'true', true);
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

  PERFORM set_config('app.allow_balance_mutation', 'true', true);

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
    PERFORM set_config('app.allow_balance_mutation', 'true', true);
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

      PERFORM set_config('app.allow_balance_mutation', 'true', true);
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
