-- Migration 0011: Strict RLS Policies for Client Portal (Zero cross-user & zero cross-academy access)

-- 1. Client Security Helper Functions (SECURITY DEFINER, pinned search_path)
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
    AND a.status = 'active';
$$;

-- 2. Enable RLS on new client tables
ALTER TABLE public.client_student_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_registration_requests ENABLE ROW LEVEL SECURITY;

-- client_student_links
DROP POLICY IF EXISTS "client_links_select_scoped" ON public.client_student_links;
CREATE POLICY "client_links_select_scoped" ON public.client_student_links
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

DROP POLICY IF EXISTS "client_links_manage_admin" ON public.client_student_links;
CREATE POLICY "client_links_manage_admin" ON public.client_student_links
  FOR ALL TO authenticated
  USING (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  )
  WITH CHECK (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

-- client_invitations
DROP POLICY IF EXISTS "client_invitations_manage_staff" ON public.client_invitations;
CREATE POLICY "client_invitations_manage_staff" ON public.client_invitations
  FOR ALL TO authenticated
  USING (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  )
  WITH CHECK (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

-- client_registration_requests
DROP POLICY IF EXISTS "client_requests_select_scoped" ON public.client_registration_requests;
CREATE POLICY "client_requests_select_scoped" ON public.client_registration_requests
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

DROP POLICY IF EXISTS "client_requests_manage_staff" ON public.client_registration_requests;
CREATE POLICY "client_requests_manage_staff" ON public.client_registration_requests
  FOR ALL TO authenticated
  USING (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  )
  WITH CHECK (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

-- 3. Additive Client Read Policies on Academy Tables (strictly own linked students / own academy)

-- academies: clients can read basic info of their linked academy (even if suspended, so we show suspended screen)
DROP POLICY IF EXISTS "academies_select_client" ON public.academies;
CREATE POLICY "academies_select_client" ON public.academies
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.client_student_links l
      WHERE l.academy_id = academies.id
        AND l.profile_id = auth.uid()
        AND l.status = 'active'
    )
  );

-- academy_settings: clients can read settings of their active linked academy (rules, timezone, levels)
DROP POLICY IF EXISTS "academy_settings_select_client" ON public.academy_settings;
CREATE POLICY "academy_settings_select_client" ON public.academy_settings
  FOR SELECT TO authenticated
  USING (academy_id IN (SELECT public.client_active_academy_ids()));

-- students: clients can ONLY read their own linked student profiles
DROP POLICY IF EXISTS "students_select_client" ON public.students;
CREATE POLICY "students_select_client" ON public.students
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(id));

-- guardians: clients can ONLY read guardians of their own linked students
DROP POLICY IF EXISTS "guardians_select_client" ON public.guardians;
CREATE POLICY "guardians_select_client" ON public.guardians
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(student_id));

-- student_packages: clients can ONLY read packages of their own linked students
DROP POLICY IF EXISTS "student_packages_select_client" ON public.student_packages;
CREATE POLICY "student_packages_select_client" ON public.student_packages
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(student_id));

-- balance_movements: clients can ONLY read movements of their own linked students
DROP POLICY IF EXISTS "balance_movements_select_client" ON public.balance_movements;
CREATE POLICY "balance_movements_select_client" ON public.balance_movements
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(student_id));

-- attendances: clients can ONLY read attendances of their own linked students
DROP POLICY IF EXISTS "attendances_select_client" ON public.attendances;
CREATE POLICY "attendances_select_client" ON public.attendances
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(student_id));

-- class_enrollments: clients can ONLY read enrollments of their own linked students (NEVER other students!)
DROP POLICY IF EXISTS "enrollments_select_client" ON public.class_enrollments;
CREATE POLICY "enrollments_select_client" ON public.class_enrollments
  FOR SELECT TO authenticated
  USING (public.is_linked_client_of_student(student_id));

-- classes: clients can read classes of their active linked academy to browse the schedule
DROP POLICY IF EXISTS "classes_select_client" ON public.classes;
CREATE POLICY "classes_select_client" ON public.classes
  FOR SELECT TO authenticated
  USING (academy_id IN (SELECT public.client_active_academy_ids()));

-- instructors: clients can read active instructors of their active linked academy (name shown on schedule)
DROP POLICY IF EXISTS "instructors_select_client" ON public.instructors;
CREATE POLICY "instructors_select_client" ON public.instructors
  FOR SELECT TO authenticated
  USING (academy_id IN (SELECT public.client_active_academy_ids()));

-- Grants on new tables for authenticated role (RLS governs all access)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_student_links, public.client_invitations, public.client_registration_requests TO authenticated;

REVOKE ALL ON FUNCTION public.is_linked_client_of_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_linked_client_of_student(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.client_active_academy_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.client_active_academy_ids() TO authenticated;
