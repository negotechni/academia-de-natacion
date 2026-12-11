-- Migration 0001: Initial schema for Academia de Natación
-- Safe, idempotent creation of core tables, constraints, indexes and triggers.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Utility updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  phone text,
  role text NOT NULL DEFAULT 'instructor' CHECK (role IN ('admin', 'reception', 'instructor')),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_active ON public.profiles(is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Bootstrap first user as active admin; subsequent self-signups start inactive as instructor until approved by admin
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_count integer;
  v_role text;
  v_active boolean;
  v_name text;
BEGIN
  LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;
  SELECT count(*) INTO v_existing_count FROM public.profiles;

  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(NEW.email, 'usuario'), '@', 1)
  );

  IF v_existing_count = 0 THEN
    v_role := 'admin';
    v_active := true;
  ELSE
    v_role := 'instructor';
    v_active := false;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role, is_active)
  VALUES (NEW.id, COALESCE(NEW.email, ''), v_name, v_role, v_active)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admin users from escalating their own role or active status
CREATE OR REPLACE FUNCTION public.protect_profile_privilege_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
  v_caller_active boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role, is_active INTO v_caller_role, v_caller_active
  FROM public.profiles
  WHERE id = auth.uid();

  IF NOT (v_caller_role = 'admin' AND v_caller_active = true) THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Solo un administrador activo puede cambiar el rol o el estado de acceso de un usuario.';
    END IF;
  END IF;

  -- Prevent removing the last active administrator
  IF OLD.role = 'admin' AND OLD.is_active = true AND (NEW.role <> 'admin' OR NEW.is_active = false) THEN
    IF (SELECT count(*) FROM public.profiles WHERE role = 'admin' AND is_active = true AND id <> OLD.id) = 0 THEN
      RAISE EXCEPTION 'No se puede desactivar ni cambiar el rol del último administrador activo.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_privileges ON public.profiles;
CREATE TRIGGER trg_profiles_protect_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privilege_fields();

-- 3. Academy Settings (singleton configuration table)
CREATE TABLE IF NOT EXISTS public.academy_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  academy_name text NOT NULL DEFAULT 'Academia de Natación',
  academy_phone text DEFAULT '',
  academy_email text DEFAULT '',
  academy_address text DEFAULT '',
  timezone text NOT NULL DEFAULT 'America/Mexico_City',
  currency text NOT NULL DEFAULT 'USD',
  default_class_duration_minutes integer NOT NULL DEFAULT 60 CHECK (default_class_duration_minutes BETWEEN 15 AND 360),
  low_balance_threshold_minutes integer NOT NULL DEFAULT 120 CHECK (low_balance_threshold_minutes >= 0),
  expiring_soon_days integer NOT NULL DEFAULT 7 CHECK (expiring_soon_days BETWEEN 1 AND 90),
  cancellation_notice_hours integer NOT NULL DEFAULT 12 CHECK (cancellation_notice_hours >= 0),
  allow_negative_balance boolean NOT NULL DEFAULT false,
  attendance_deduction_rules jsonb NOT NULL DEFAULT '{
    "present": { "label": "Presente", "deduct": true, "percent": 100 },
    "late": { "label": "Tarde", "deduct": true, "percent": 100 },
    "absent": { "label": "Ausente", "deduct": true, "percent": 100 },
    "cancelled_on_time": { "label": "Cancelación a tiempo", "deduct": false, "percent": 0 },
    "cancelled_late": { "label": "Cancelación tardía", "deduct": true, "percent": 100 },
    "excused": { "label": "Justificada", "deduct": false, "percent": 0 }
  }'::jsonb,
  swimming_levels jsonb NOT NULL DEFAULT '[
    { "code": "infantil", "name": "Infantil / Adaptación", "color": "#06b6d4", "description": "Familiarización acuática y seguridad básica" },
    { "code": "principiante", "name": "Principiante", "color": "#0ea5e9", "description": "Flotación, respiración y patada inicial" },
    { "code": "intermedio", "name": "Intermedio", "color": "#2563eb", "description": "Estilos crol, dorso y resistencia moderada" },
    { "code": "avanzado", "name": "Avanzado", "color": "#4f46e5", "description": "Cuatro estilos, virajes y técnica avanzada" },
    { "code": "competitivo", "name": "Competitivo", "color": "#0f766e", "description": "Entrenamiento de rendimiento y velocidad" }
  ]'::jsonb,
  payment_methods jsonb NOT NULL DEFAULT '["Efectivo", "Transferencia", "Tarjeta", "Otro"]'::jsonb,
  cancellation_policy_notes text DEFAULT 'Las cancelaciones con al menos 12 horas de anticipación no descuentan saldo de clases.',
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.academy_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_academy_settings_updated_at ON public.academy_settings;
CREATE TRIGGER trg_academy_settings_updated_at
  BEFORE UPDATE ON public.academy_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Instructors
CREATE TABLE IF NOT EXISTS public.instructors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text,
  phone text,
  specialties text[] NOT NULL DEFAULT '{}',
  availability jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instructors_active ON public.instructors(is_active);
CREATE INDEX IF NOT EXISTS idx_instructors_profile ON public.instructors(profile_id);

DROP TRIGGER IF EXISTS trg_instructors_updated_at ON public.instructors;
CREATE TRIGGER trg_instructors_updated_at
  BEFORE UPDATE ON public.instructors
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Students
CREATE TABLE IF NOT EXISTS public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  birth_date date,
  is_minor boolean NOT NULL DEFAULT false,
  email text,
  phone text,
  emergency_contact text,
  level_code text NOT NULL DEFAULT 'principiante',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'paused')),
  enrolled_at date NOT NULL DEFAULT current_date,
  medical_notes text,
  notes text,
  balance_minutes integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_students_status ON public.students(status);
CREATE INDEX IF NOT EXISTS idx_students_level ON public.students(level_code);
CREATE INDEX IF NOT EXISTS idx_students_balance ON public.students(balance_minutes);
CREATE INDEX IF NOT EXISTS idx_students_name ON public.students(full_name);

DROP TRIGGER IF EXISTS trg_students_updated_at ON public.students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Guardians (Responsables para alumnos menores de edad)
CREATE TABLE IF NOT EXISTS public.guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  relationship text NOT NULL DEFAULT 'Padre / Madre',
  phone text NOT NULL,
  email text,
  is_primary boolean NOT NULL DEFAULT true,
  notes text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guardians_student ON public.guardians(student_id);

DROP TRIGGER IF EXISTS trg_guardians_updated_at ON public.guardians;
CREATE TRIGGER trg_guardians_updated_at
  BEFORE UPDATE ON public.guardians
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Packages Catalog
CREATE TABLE IF NOT EXISTS public.packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  total_minutes integer NOT NULL CHECK (total_minutes > 0),
  price numeric(10, 2) CHECK (price IS NULL OR price >= 0),
  validity_days integer CHECK (validity_days IS NULL OR validity_days > 0),
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_packages_active ON public.packages(is_active);

DROP TRIGGER IF EXISTS trg_packages_updated_at ON public.packages;
CREATE TRIGGER trg_packages_updated_at
  BEFORE UPDATE ON public.packages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. Student Packages (Assigned packages)
CREATE TABLE IF NOT EXISTS public.student_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  package_id uuid REFERENCES public.packages(id) ON DELETE SET NULL,
  package_name text NOT NULL,
  total_minutes integer NOT NULL CHECK (total_minutes > 0),
  remaining_minutes integer NOT NULL DEFAULT 0 CHECK (remaining_minutes >= 0),
  price numeric(10, 2) CHECK (price IS NULL OR price >= 0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  expires_at date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'expired', 'cancelled')),
  notes text,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_packages_student ON public.student_packages(student_id);
CREATE INDEX IF NOT EXISTS idx_student_packages_status_exp ON public.student_packages(status, expires_at);

DROP TRIGGER IF EXISTS trg_student_packages_updated_at ON public.student_packages;
CREATE TRIGGER trg_student_packages_updated_at
  BEFORE UPDATE ON public.student_packages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Class Recurrence Rules
CREATE TABLE IF NOT EXISTS public.class_recurrence_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  instructor_id uuid REFERENCES public.instructors(id) ON DELETE SET NULL,
  level_code text NOT NULL,
  days_of_week smallint[] NOT NULL CHECK (array_length(days_of_week, 1) > 0),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 100),
  lane_or_pool text,
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recurrence_active ON public.class_recurrence_rules(is_active);

DROP TRIGGER IF EXISTS trg_recurrence_updated_at ON public.class_recurrence_rules;
CREATE TRIGGER trg_recurrence_updated_at
  BEFORE UPDATE ON public.class_recurrence_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. Classes (Scheduled Sessions)
CREATE TABLE IF NOT EXISTS public.classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recurrence_rule_id uuid REFERENCES public.class_recurrence_rules(id) ON DELETE SET NULL,
  title text NOT NULL,
  class_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  duration_minutes integer GENERATED ALWAYS AS ((EXTRACT(EPOCH FROM (end_time - start_time)))::integer / 60) STORED,
  instructor_id uuid REFERENCES public.instructors(id) ON DELETE SET NULL,
  level_code text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 100),
  lane_or_pool text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  is_exception boolean NOT NULL DEFAULT false,
  notes text,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classes_date ON public.classes(class_date, start_time);
CREATE INDEX IF NOT EXISTS idx_classes_instructor ON public.classes(instructor_id, class_date);
CREATE INDEX IF NOT EXISTS idx_classes_level ON public.classes(level_code);
CREATE INDEX IF NOT EXISTS idx_classes_status ON public.classes(status);

-- Prevent duplicate recurring sessions
CREATE UNIQUE INDEX IF NOT EXISTS uq_classes_recurrence_slot
  ON public.classes(recurrence_rule_id, class_date, start_time)
  WHERE recurrence_rule_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_classes_updated_at ON public.classes;
CREATE TRIGGER trg_classes_updated_at
  BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent instructor overlapping classes on the same date
CREATE OR REPLACE FUNCTION public.validate_class_schedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'La hora de finalización debe ser posterior a la hora de inicio.';
  END IF;

  IF NEW.instructor_id IS NOT NULL AND NEW.status <> 'cancelled' THEN
    IF EXISTS (
      SELECT 1
      FROM public.classes c
      WHERE c.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND c.instructor_id = NEW.instructor_id
        AND c.class_date = NEW.class_date
        AND c.status <> 'cancelled'
        AND NEW.start_time < c.end_time
        AND NEW.end_time > c.start_time
    ) THEN
      RAISE EXCEPTION 'El instructor ya tiene otra clase asignada que se superpone en ese horario.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_classes_validate_schedule ON public.classes;
CREATE TRIGGER trg_classes_validate_schedule
  BEFORE INSERT OR UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.validate_class_schedule();

-- 11. Class Enrollments
CREATE TABLE IF NOT EXISTS public.class_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled', 'cancelled')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancellation_reason text,
  enrolled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  CONSTRAINT uq_class_enrollment UNIQUE (class_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_class ON public.class_enrollments(class_id, status);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON public.class_enrollments(student_id);

-- 12. Attendances
CREATE TABLE IF NOT EXISTS public.attendances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  enrollment_id uuid REFERENCES public.class_enrollments(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'late', 'cancelled_on_time', 'cancelled_late', 'excused')),
  consumed_minutes integer NOT NULL DEFAULT 0 CHECK (consumed_minutes >= 0),
  charged_minutes integer NOT NULL DEFAULT 0 CHECK (charged_minutes >= 0),
  notes text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  CONSTRAINT uq_attendance_class_student UNIQUE (class_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_attendances_class ON public.attendances(class_id);
CREATE INDEX IF NOT EXISTS idx_attendances_student ON public.attendances(student_id);
CREATE INDEX IF NOT EXISTS idx_attendances_status ON public.attendances(status);

DROP TRIGGER IF EXISTS trg_attendances_updated_at ON public.attendances;
CREATE TRIGGER trg_attendances_updated_at
  BEFORE UPDATE ON public.attendances
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 13. Immutable Balance Movements Ledger
CREATE TABLE IF NOT EXISTS public.balance_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  student_package_id uuid REFERENCES public.student_packages(id) ON DELETE SET NULL,
  attendance_id uuid REFERENCES public.attendances(id) ON DELETE SET NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('purchase_assignment', 'consumption', 'adjustment', 'refund', 'expiration')),
  delta_minutes integer NOT NULL CHECK (delta_minutes <> 0),
  balance_after_minutes integer NOT NULL,
  reason text NOT NULL,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_balance_movements_student ON public.balance_movements(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_balance_movements_type ON public.balance_movements(movement_type);
CREATE INDEX IF NOT EXISTS idx_balance_movements_attendance ON public.balance_movements(attendance_id);

CREATE OR REPLACE FUNCTION public.prevent_balance_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.is_demo = true AND current_setting('app.allow_demo_cleanup', true) = 'true' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'El historial de movimientos de saldo es inmutable y no puede modificarse ni eliminarse.';
END;
$$;

DROP TRIGGER IF EXISTS trg_balance_movements_immutable ON public.balance_movements;
CREATE TRIGGER trg_balance_movements_immutable
  BEFORE UPDATE OR DELETE ON public.balance_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_balance_movement_mutation();

-- 14. Payments (Manual payment tracking)
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  student_package_id uuid REFERENCES public.student_packages(id) ON DELETE SET NULL,
  amount numeric(10, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  payment_date date NOT NULL DEFAULT current_date,
  payment_method text NOT NULL DEFAULT 'Efectivo',
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'pending', 'cancelled', 'refunded')),
  reference text,
  notes text,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_student ON public.payments(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments(payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(status);

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
