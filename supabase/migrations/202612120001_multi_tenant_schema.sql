-- Migration 0007: Multi-academy platform schema, memberships, invitations, immutable audit logs, and safe data backfill

-- 1. Academies (Tenants)
CREATE TABLE IF NOT EXISTS public.academies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  contact_email text DEFAULT '',
  contact_phone text DEFAULT '',
  address text DEFAULT '',
  timezone text NOT NULL DEFAULT 'America/Mexico_City',
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  suspended_reason text,
  suspended_at timestamptz,
  archived_at timestamptz,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_academies_status ON public.academies(status);
CREATE INDEX IF NOT EXISTS idx_academies_slug ON public.academies(slug);

DROP TRIGGER IF EXISTS trg_academies_updated_at ON public.academies;
CREATE TRIGGER trg_academies_updated_at
  BEFORE UPDATE ON public.academies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Extend profiles with global superadmin flag, platform status, forced password change, and session revocation
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_superadmin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS platform_status text NOT NULL DEFAULT 'active' CHECK (platform_status IN ('active', 'suspended')),
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS session_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS active_academy_id uuid REFERENCES public.academies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_superadmin ON public.profiles(is_superadmin) WHERE is_superadmin = true;
CREATE INDEX IF NOT EXISTS idx_profiles_platform_status ON public.profiles(platform_status);

-- 3. Academy Memberships (strictly academy-scoped roles, separated from global superadmin)
CREATE TABLE IF NOT EXISTS public.academy_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES public.academies(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'reception', 'instructor')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_academy_membership UNIQUE (academy_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_academy ON public.academy_memberships(academy_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_profile ON public.academy_memberships(profile_id, status);

DROP TRIGGER IF EXISTS trg_academy_memberships_updated_at ON public.academy_memberships;
CREATE TRIGGER trg_academy_memberships_updated_at
  BEFORE UPDATE ON public.academy_memberships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Academy Invitations (pre-authorized invitations linked to Supabase Auth onboarding)
CREATE TABLE IF NOT EXISTS public.academy_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  role text NOT NULL CHECK (role IN ('admin', 'reception', 'instructor')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_academy_invitation
  ON public.academy_invitations(academy_id, lower(email))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_invitations_email ON public.academy_invitations(lower(email), status);

DROP TRIGGER IF EXISTS trg_academy_invitations_updated_at ON public.academy_invitations;
CREATE TRIGGER trg_academy_invitations_updated_at
  BEFORE UPDATE ON public.academy_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Immutable Platform Audit Logs
CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text,
  action text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('academy', 'user', 'membership', 'invitation', 'security', 'settings')),
  target_id text,
  target_label text,
  academy_id uuid REFERENCES public.academies(id) ON DELETE SET NULL,
  reason text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.platform_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_academy ON public.platform_audit_logs(academy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.platform_audit_logs(action);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'El historial de auditoría administrativa es inmutable y no puede modificarse ni eliminarse.';
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_audit_logs_immutable ON public.platform_audit_logs;
CREATE TRIGGER trg_platform_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.platform_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 6. Convert academy_settings from singleton id=1 to per-academy settings
ALTER TABLE public.academy_settings DROP CONSTRAINT IF EXISTS academy_settings_id_check;
CREATE SEQUENCE IF NOT EXISTS public.academy_settings_id_seq;
SELECT setval('public.academy_settings_id_seq', COALESCE((SELECT max(id) FROM public.academy_settings), 1));
ALTER TABLE public.academy_settings ALTER COLUMN id SET DEFAULT nextval('public.academy_settings_id_seq');
ALTER TABLE public.academy_settings ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE CASCADE;

-- 7. Add academy_id to all tenant operational tables
ALTER TABLE public.instructors ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.guardians ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.student_packages ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.class_recurrence_rules ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.class_enrollments ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.attendances ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.balance_movements ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS academy_id uuid REFERENCES public.academies(id) ON DELETE RESTRICT;

-- 8. Backfill existing data into an initial academy without losing any records
DO $$
DECLARE
  v_default_academy_id uuid;
  v_settings public.academy_settings%ROWTYPE;
BEGIN
  SELECT id INTO v_default_academy_id FROM public.academies ORDER BY created_at ASC LIMIT 1;

  IF v_default_academy_id IS NULL THEN
    SELECT * INTO v_settings FROM public.academy_settings ORDER BY id ASC LIMIT 1;
    INSERT INTO public.academies (
      name, slug, contact_email, contact_phone, address, timezone, currency, status, notes
    )
    VALUES (
      COALESCE(NULLIF(trim(v_settings.academy_name), ''), 'Academia Principal'),
      'academia-principal',
      COALESCE(v_settings.academy_email, ''),
      COALESCE(v_settings.academy_phone, ''),
      COALESCE(v_settings.academy_address, ''),
      COALESCE(v_settings.timezone, 'America/Mexico_City'),
      COALESCE(v_settings.currency, 'USD'),
      'active',
      'Academia inicial migrada automáticamente.'
    )
    RETURNING id INTO v_default_academy_id;
  END IF;

  UPDATE public.academy_settings SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.instructors SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.students SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.guardians SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.packages SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.student_packages SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.class_recurrence_rules SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.classes SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.class_enrollments SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  UPDATE public.attendances SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  ALTER TABLE public.balance_movements DISABLE TRIGGER trg_balance_movements_immutable;
  UPDATE public.balance_movements SET academy_id = v_default_academy_id WHERE academy_id IS NULL;
  ALTER TABLE public.balance_movements ENABLE TRIGGER trg_balance_movements_immutable;
  UPDATE public.payments SET academy_id = v_default_academy_id WHERE academy_id IS NULL;

  -- Migrate existing active/non-superadmin profiles into academy_memberships
  INSERT INTO public.academy_memberships (academy_id, profile_id, role, status)
  SELECT
    v_default_academy_id,
    p.id,
    p.role,
    CASE WHEN p.is_active THEN 'active' ELSE 'suspended' END
  FROM public.profiles p
  WHERE lower(p.email) <> 'negotechni@gmail.com'
  ON CONFLICT (academy_id, profile_id) DO NOTHING;

  UPDATE public.profiles
  SET active_academy_id = v_default_academy_id
  WHERE active_academy_id IS NULL
    AND lower(email) <> 'negotechni@gmail.com';

  -- If negotechni@gmail.com already exists, mark as superadmin
  UPDATE public.profiles
  SET is_superadmin = true, platform_status = 'active', is_active = true
  WHERE lower(email) = 'negotechni@gmail.com';
END;
$$;

-- 9. Enforce NOT NULL and tenant-scoped constraints/indexes
ALTER TABLE public.academy_settings ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.instructors ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.students ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.guardians ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.packages ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.student_packages ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.class_recurrence_rules ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.classes ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.class_enrollments ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.attendances ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.balance_movements ALTER COLUMN academy_id SET NOT NULL;
ALTER TABLE public.payments ALTER COLUMN academy_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_academy_settings_academy ON public.academy_settings(academy_id);

-- Allow a user profile to be linked as instructor per academy instead of globally unique
ALTER TABLE public.instructors DROP CONSTRAINT IF EXISTS instructors_profile_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_instructors_academy_profile
  ON public.instructors(academy_id, profile_id)
  WHERE profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_instructors_academy ON public.instructors(academy_id);
CREATE INDEX IF NOT EXISTS idx_students_academy ON public.students(academy_id, status);
CREATE INDEX IF NOT EXISTS idx_guardians_academy ON public.guardians(academy_id);
CREATE INDEX IF NOT EXISTS idx_packages_academy ON public.packages(academy_id, is_active);
CREATE INDEX IF NOT EXISTS idx_student_packages_academy ON public.student_packages(academy_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_recurrence_academy ON public.class_recurrence_rules(academy_id);
CREATE INDEX IF NOT EXISTS idx_classes_academy_date ON public.classes(academy_id, class_date, start_time);
CREATE INDEX IF NOT EXISTS idx_enrollments_academy ON public.class_enrollments(academy_id, class_id);
CREATE INDEX IF NOT EXISTS idx_attendances_academy ON public.attendances(academy_id, class_id);
CREATE INDEX IF NOT EXISTS idx_balance_movements_academy ON public.balance_movements(academy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_academy_date ON public.payments(academy_id, payment_date DESC);

-- 10. Auto-provision academy_settings when a new academy is created
CREATE OR REPLACE FUNCTION public.create_default_academy_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.academy_settings (
    academy_id, academy_name, academy_phone, academy_email, academy_address, timezone, currency
  )
  VALUES (
    NEW.id, NEW.name, COALESCE(NEW.contact_phone, ''), COALESCE(NEW.contact_email, ''),
    COALESCE(NEW.address, ''), NEW.timezone, NEW.currency
  )
  ON CONFLICT (academy_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_academies_create_settings ON public.academies;
CREATE TRIGGER trg_academies_create_settings
  AFTER INSERT ON public.academies
  FOR EACH ROW EXECUTE FUNCTION public.create_default_academy_settings();

-- 11. Update validate_class_schedule() to enforce same-academy instructor and overlap scoping
CREATE OR REPLACE FUNCTION public.validate_class_schedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'La hora de finalización debe ser posterior a la hora de inicio.';
  END IF;

  IF NEW.instructor_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.instructors i
      WHERE i.id = NEW.instructor_id AND i.academy_id = NEW.academy_id
    ) THEN
      RAISE EXCEPTION 'El instructor seleccionado no pertenece a esta academia.';
    END IF;

    IF NEW.status <> 'cancelled' THEN
      IF EXISTS (
        SELECT 1
        FROM public.classes c
        WHERE c.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
          AND c.academy_id = NEW.academy_id
          AND c.instructor_id = NEW.instructor_id
          AND c.class_date = NEW.class_date
          AND c.status <> 'cancelled'
          AND NEW.start_time < c.end_time
          AND NEW.end_time > c.start_time
      ) THEN
        RAISE EXCEPTION 'El instructor ya tiene otra clase asignada que se superpone en ese horario.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 12. Prevent leaving any active academy without an active admin
CREATE OR REPLACE FUNCTION public.enforce_academy_has_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_academy_status text;
  v_remaining_admins integer;
BEGIN
  IF OLD.role = 'admin' AND OLD.status = 'active' THEN
    IF TG_OP = 'DELETE' OR NEW.role <> 'admin' OR NEW.status <> 'active' THEN
      SELECT status INTO v_academy_status FROM public.academies WHERE id = OLD.academy_id;
      IF v_academy_status = 'active' THEN
        SELECT count(*) INTO v_remaining_admins
        FROM public.academy_memberships m
        JOIN public.profiles p ON p.id = m.profile_id
        WHERE m.academy_id = OLD.academy_id
          AND m.id <> OLD.id
          AND m.role = 'admin'
          AND m.status = 'active'
          AND p.platform_status = 'active';

        IF v_remaining_admins = 0 THEN
          RAISE EXCEPTION 'Una academia activa no puede quedarse sin al menos un administrador activo. Asigna otro administrador primero o suspende la academia.';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_memberships_require_admin ON public.academy_memberships;
CREATE TRIGGER trg_memberships_require_admin
  BEFORE UPDATE OR DELETE ON public.academy_memberships
  FOR EACH ROW EXECUTE FUNCTION public.enforce_academy_has_admin();

-- 13. Protect global privilege fields & prevent suspending/demoting last superadmin or self-suspension
CREATE OR REPLACE FUNCTION public.protect_profile_privilege_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_superadmin boolean := false;
  v_caller_status text;
  v_remaining_superadmins integer;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT is_superadmin, platform_status INTO v_caller_superadmin, v_caller_status
    FROM public.profiles
    WHERE id = auth.uid();

    IF NOT (COALESCE(v_caller_superadmin, false) AND v_caller_status = 'active') THEN
      IF NEW.is_superadmin IS DISTINCT FROM OLD.is_superadmin
         OR NEW.platform_status IS DISTINCT FROM OLD.platform_status
         OR NEW.session_revoked_at IS DISTINCT FROM OLD.session_revoked_at THEN
        RAISE EXCEPTION 'Solo un superadministrador activo puede modificar privilegios globales o el estado de plataforma.';
      END IF;

      -- Non-superadmin users cannot self-clear must_change_password without RPC
      IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
         AND current_setting('app.allow_password_clear', true) IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'El cambio obligatorio de contraseña debe completarse mediante el flujo de seguridad.';
      END IF;
    END IF;

    -- Prevent superadmin self-suspension accidentally
    IF OLD.id = auth.uid() AND NEW.platform_status = 'suspended' THEN
      RAISE EXCEPTION 'No puedes suspender tu propia cuenta de superadministrador.';
    END IF;
  END IF;

  -- Prevent removing or suspending the last active superadmin
  IF OLD.is_superadmin = true AND OLD.platform_status = 'active'
     AND (NEW.is_superadmin = false OR NEW.platform_status <> 'active') THEN
    SELECT count(*) INTO v_remaining_superadmins
    FROM public.profiles
    WHERE is_superadmin = true AND platform_status = 'active' AND id <> OLD.id;

    IF v_remaining_superadmins = 0 THEN
      RAISE EXCEPTION 'No se puede suspender ni retirar privilegios al último superadministrador activo de la plataforma.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 14. Updated handle_new_user(): secure superadmin provisioning for negotechni@gmail.com + pending invitations auto-claim
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_name text;
  v_is_super boolean := false;
  v_must_change boolean := false;
  v_inv RECORD;
  v_first_academy uuid := NULL;
  v_first_role text := 'instructor';
  v_claimed_any boolean := false;
BEGIN
  v_email := lower(trim(COALESCE(NEW.email, '')));
  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(v_email, 'usuario'), '@', 1)
  );

  -- Only server-controlled app_metadata can flag temporary passwords
  v_must_change := COALESCE((NEW.raw_app_meta_data->>'must_change_password')::boolean, false);

  -- Designated platform creator email (provisioned via Supabase Auth invite or verified signup, never hardcoded password)
  IF v_email = 'negotechni@gmail.com' THEN
    v_is_super := true;
  END IF;

  INSERT INTO public.profiles (
    id, email, full_name, role, is_active, is_superadmin, platform_status, must_change_password
  )
  VALUES (
    NEW.id,
    v_email,
    v_name,
    CASE WHEN v_is_super THEN 'admin' ELSE 'instructor' END,
    v_is_super,
    v_is_super,
    'active',
    v_must_change
  )
  ON CONFLICT (id) DO NOTHING;

  IF v_is_super THEN
    INSERT INTO public.platform_audit_logs (
      actor_id, actor_email, action, target_type, target_id, target_label, reason, after_data
    )
    VALUES (
      NEW.id, v_email, 'superadmin.provisioned', 'user', NEW.id::text, v_email,
      'Aprovisionamiento inicial de superadministrador mediante Supabase Auth.',
      jsonb_build_object('email', v_email, 'is_superadmin', true, 'must_change_password', v_must_change)
    );
  END IF;

  -- Automatically claim any valid pending invitations for this email
  FOR v_inv IN
    SELECT *
    FROM public.academy_invitations
    WHERE lower(email) = v_email
      AND status = 'pending'
      AND expires_at > now()
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    INSERT INTO public.academy_memberships (academy_id, profile_id, role, status, invited_by)
    VALUES (v_inv.academy_id, NEW.id, v_inv.role, 'active', v_inv.invited_by)
    ON CONFLICT (academy_id, profile_id) DO UPDATE
      SET role = EXCLUDED.role, status = 'active', revoked_at = NULL;

    UPDATE public.academy_invitations
    SET status = 'accepted', accepted_by = NEW.id
    WHERE id = v_inv.id;

    IF v_first_academy IS NULL THEN
      v_first_academy := v_inv.academy_id;
      v_first_role := v_inv.role;
    END IF;
    v_claimed_any := true;

    INSERT INTO public.platform_audit_logs (
      actor_id, actor_email, action, target_type, target_id, target_label, academy_id, reason, after_data
    )
    VALUES (
      NEW.id, v_email, 'invitation.accepted', 'invitation', v_inv.id::text, v_email, v_inv.academy_id,
      'Invitación aceptada automáticamente al crear cuenta.',
      jsonb_build_object('role', v_inv.role, 'academy_id', v_inv.academy_id)
    );
  END LOOP;

  IF v_claimed_any THEN
    UPDATE public.profiles
    SET active_academy_id = COALESCE(active_academy_id, v_first_academy),
        role = v_first_role,
        is_active = true
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;
