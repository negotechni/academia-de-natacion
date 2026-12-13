-- Migration 0010: Client Portal schema — client-student links, single-use invitations,
-- academy registration requests, waitlist, configurable cancellation & time-mode rules.

-- 1. Extend academy_settings with configurable portal, booking, waitlist, cancellation & attendance time rules
ALTER TABLE public.academy_settings
  ALTER COLUMN cancellation_notice_hours SET DEFAULT 24,
  ADD COLUMN IF NOT EXISTS enforce_level_compatibility boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS enable_waitlist boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS late_cancellation_action text NOT NULL DEFAULT 'consume_credit'
    CHECK (late_cancellation_action IN ('consume_credit', 'keep_credit')),
  ADD COLUMN IF NOT EXISTS no_show_action text NOT NULL DEFAULT 'consume_credit'
    CHECK (no_show_action IN ('consume_credit', 'keep_credit')),
  ADD COLUMN IF NOT EXISTS attendance_time_mode text NOT NULL DEFAULT 'scheduled_duration'
    CHECK (attendance_time_mode IN ('scheduled_duration', 'actual_minutes'));

-- Update default 12h notice to 24h where still at initial default
UPDATE public.academy_settings
SET cancellation_notice_hours = 24,
    cancellation_policy_notes = 'Puedes cancelar sin penalización hasta 24 horas antes del inicio de la clase (según la zona horaria de la academia).'
WHERE cancellation_notice_hours = 12
  AND (cancellation_policy_notes IS NULL OR cancellation_policy_notes LIKE '%12 horas%');

-- 2. Extend class_enrollments for client booking, waitlist & cancellation tracking
ALTER TABLE public.class_enrollments
  DROP CONSTRAINT IF EXISTS class_enrollments_status_check;

ALTER TABLE public.class_enrollments
  ADD CONSTRAINT class_enrollments_status_check
    CHECK (status IN ('enrolled', 'waitlisted', 'cancelled', 'cancelled_late')),
  ADD COLUMN IF NOT EXISTS booked_by_role text NOT NULL DEFAULT 'staff'
    CHECK (booked_by_role IN ('staff', 'client')),
  ADD COLUMN IF NOT EXISTS waitlist_position integer,
  ADD COLUMN IF NOT EXISTS cancelled_within_deadline boolean,
  ADD COLUMN IF NOT EXISTS penalty_minutes integer NOT NULL DEFAULT 0 CHECK (penalty_minutes >= 0);

CREATE INDEX IF NOT EXISTS idx_enrollments_waitlist
  ON public.class_enrollments(class_id, status, waitlist_position);

-- 3. Extend attendances with scheduled vs actual time mode and movement trace
ALTER TABLE public.attendances
  ADD COLUMN IF NOT EXISTS time_mode text NOT NULL DEFAULT 'scheduled_duration'
    CHECK (time_mode IN ('scheduled_duration', 'actual_minutes')),
  ADD COLUMN IF NOT EXISTS actual_minutes integer CHECK (actual_minutes IS NULL OR actual_minutes >= 0),
  ADD COLUMN IF NOT EXISTS last_movement_id uuid REFERENCES public.balance_movements(id) ON DELETE SET NULL;

-- 4. Client <-> Student Links (separates login account from student record; 1 parent can manage N children)
CREATE TABLE IF NOT EXISTS public.client_student_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  relationship text NOT NULL DEFAULT 'Titular',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  verified_via text NOT NULL DEFAULT 'invitation'
    CHECK (verified_via IN ('invitation', 'request_approval', 'admin_manual')),
  linked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_client_student_link UNIQUE (academy_id, profile_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_client_links_profile ON public.client_student_links(profile_id, status);
CREATE INDEX IF NOT EXISTS idx_client_links_student ON public.client_student_links(student_id, status);
CREATE INDEX IF NOT EXISTS idx_client_links_academy ON public.client_student_links(academy_id, status);

DROP TRIGGER IF EXISTS trg_client_student_links_updated_at ON public.client_student_links;
CREATE TRIGGER trg_client_student_links_updated_at
  BEFORE UPDATE ON public.client_student_links
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Single-use Expiring Client Invitations (stores SHA-256 hash of token only)
CREATE TABLE IF NOT EXISTS public.client_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text,
  relationship text NOT NULL DEFAULT 'Titular',
  student_ids uuid[] NOT NULL CHECK (array_length(student_ids, 1) > 0),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '72 hours'),
  used_at timestamptz,
  accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resend_count integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_invitations_academy ON public.client_invitations(academy_id, status);
CREATE INDEX IF NOT EXISTS idx_client_invitations_email ON public.client_invitations(lower(email), status);

DROP TRIGGER IF EXISTS trg_client_invitations_updated_at ON public.client_invitations;
CREATE TRIGGER trg_client_invitations_updated_at
  BEFORE UPDATE ON public.client_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Client Registration Requests (submitted via academy-specific link /solicitar/[slug])
CREATE TABLE IF NOT EXISTS public.client_registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES public.academies(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  applicant_name text NOT NULL,
  applicant_email text NOT NULL,
  applicant_phone text,
  is_guardian boolean NOT NULL DEFAULT false,
  relationship text NOT NULL DEFAULT 'Titular',
  student_name text NOT NULL,
  student_birth_date date,
  requested_level_code text DEFAULT 'principiante',
  notes text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  linked_student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_requests_academy ON public.client_registration_requests(academy_id, status);
CREATE INDEX IF NOT EXISTS idx_client_requests_email ON public.client_registration_requests(lower(applicant_email), status);

DROP TRIGGER IF EXISTS trg_client_requests_updated_at ON public.client_registration_requests;
CREATE TRIGGER trg_client_requests_updated_at
  BEFORE UPDATE ON public.client_registration_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Extend audit log target_type to include client portal events cleanly
ALTER TABLE public.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_logs_target_type_check;
ALTER TABLE public.platform_audit_logs
  ADD CONSTRAINT platform_audit_logs_target_type_check
    CHECK (target_type IN ('academy', 'user', 'membership', 'invitation', 'security', 'settings', 'client_link', 'client_request'));
