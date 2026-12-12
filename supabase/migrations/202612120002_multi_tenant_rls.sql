-- Migration 0008: Strict Multi-Tenant & Global Superadmin RLS Policies

-- 1. Core Role & Tenant Resolution Helpers (SECURITY DEFINER, pinned search_path)
CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_superadmin = true
      AND platform_status = 'active'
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
    -- Preferred active_academy_id if user has an active membership and the academy is active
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
      LIMIT 1
    ),
    -- Fallback to first active membership in an active academy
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
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_academy_id() IS NOT NULL AND public.current_user_role() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_reception()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'reception'), false);
$$;

CREATE OR REPLACE FUNCTION public.current_instructor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id
  FROM public.instructors i
  WHERE i.profile_id = auth.uid()
    AND i.academy_id = public.current_academy_id()
    AND i.is_active = true
    AND public.is_active_staff()
  LIMIT 1;
$$;

-- 2. Enable RLS on new platform tables
ALTER TABLE public.academies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;

-- 3. Platform Table Policies

-- academies
DROP POLICY IF EXISTS "academies_select_scoped" ON public.academies;
CREATE POLICY "academies_select_scoped" ON public.academies
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.academy_memberships m
      WHERE m.academy_id = academies.id
        AND m.profile_id = auth.uid()
        AND m.status IN ('active', 'suspended')
    )
  );

DROP POLICY IF EXISTS "academies_manage_superadmin" ON public.academies;
CREATE POLICY "academies_manage_superadmin" ON public.academies
  FOR ALL TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- academy_memberships
DROP POLICY IF EXISTS "memberships_select_scoped" ON public.academy_memberships;
CREATE POLICY "memberships_select_scoped" ON public.academy_memberships
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR profile_id = auth.uid()
    OR (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  );

DROP POLICY IF EXISTS "memberships_manage_superadmin" ON public.academy_memberships;
CREATE POLICY "memberships_manage_superadmin" ON public.academy_memberships
  FOR ALL TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

DROP POLICY IF EXISTS "memberships_update_academy_admin" ON public.academy_memberships;
CREATE POLICY "memberships_update_academy_admin" ON public.academy_memberships
  FOR UPDATE TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin());

-- academy_invitations
DROP POLICY IF EXISTS "invitations_select_scoped" ON public.academy_invitations;
CREATE POLICY "invitations_select_scoped" ON public.academy_invitations
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_admin())
  );

DROP POLICY IF EXISTS "invitations_manage_superadmin" ON public.academy_invitations;
CREATE POLICY "invitations_manage_superadmin" ON public.academy_invitations
  FOR ALL TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

DROP POLICY IF EXISTS "invitations_manage_academy_admin" ON public.academy_invitations;
CREATE POLICY "invitations_manage_academy_admin" ON public.academy_invitations
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin());

-- platform_audit_logs (strictly superadmin read-only; writes only through SECURITY DEFINER RPCs/triggers)
DROP POLICY IF EXISTS "audit_logs_select_superadmin" ON public.platform_audit_logs;
CREATE POLICY "audit_logs_select_superadmin" ON public.platform_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_superadmin());

-- profiles (strictly scoped: self, superadmin, or staff viewing members of THEIR OWN academy only)
DROP POLICY IF EXISTS "profiles_select_self_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_self_or_staff" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_superadmin()
    OR (
      public.is_admin_or_reception()
      AND EXISTS (
        SELECT 1 FROM public.academy_memberships m
        WHERE m.profile_id = profiles.id
          AND m.academy_id = public.current_academy_id()
      )
    )
  );

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_superadmin())
  WITH CHECK (id = auth.uid() OR public.is_superadmin());

-- 4. Tenant-Scoped Policies on ALL 11 Academy Operational Tables

-- academy_settings
DROP POLICY IF EXISTS "academy_settings_select_staff" ON public.academy_settings;
CREATE POLICY "academy_settings_select_staff" ON public.academy_settings
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR (academy_id = public.current_academy_id() AND public.is_active_staff())
  );

DROP POLICY IF EXISTS "academy_settings_update_admin" ON public.academy_settings;
CREATE POLICY "academy_settings_update_admin" ON public.academy_settings
  FOR UPDATE TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin());

-- instructors
DROP POLICY IF EXISTS "instructors_select_staff" ON public.instructors;
CREATE POLICY "instructors_select_staff" ON public.instructors
  FOR SELECT TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_active_staff());

DROP POLICY IF EXISTS "instructors_manage_admin" ON public.instructors;
CREATE POLICY "instructors_manage_admin" ON public.instructors
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin());

-- students
DROP POLICY IF EXISTS "students_select_staff" ON public.students;
CREATE POLICY "students_select_staff" ON public.students
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1
          FROM public.class_enrollments ce
          JOIN public.classes c ON c.id = ce.class_id
          WHERE ce.student_id = students.id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "students_insert_admin_reception" ON public.students;
CREATE POLICY "students_insert_admin_reception" ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

DROP POLICY IF EXISTS "students_update_admin_reception" ON public.students;
CREATE POLICY "students_update_admin_reception" ON public.students
  FOR UPDATE TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- guardians
DROP POLICY IF EXISTS "guardians_select_staff" ON public.guardians;
CREATE POLICY "guardians_select_staff" ON public.guardians
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1
          FROM public.class_enrollments ce
          JOIN public.classes c ON c.id = ce.class_id
          WHERE ce.student_id = guardians.student_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "guardians_manage_admin_reception" ON public.guardians;
CREATE POLICY "guardians_manage_admin_reception" ON public.guardians
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- packages
DROP POLICY IF EXISTS "packages_select_staff" ON public.packages;
CREATE POLICY "packages_select_staff" ON public.packages
  FOR SELECT TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_active_staff());

DROP POLICY IF EXISTS "packages_manage_admin_reception" ON public.packages;
CREATE POLICY "packages_manage_admin_reception" ON public.packages
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- student_packages
DROP POLICY IF EXISTS "student_packages_select_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_select_admin_reception" ON public.student_packages
  FOR SELECT TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

DROP POLICY IF EXISTS "student_packages_insert_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_insert_admin_reception" ON public.student_packages
  FOR INSERT TO authenticated
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

DROP POLICY IF EXISTS "student_packages_update_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_update_admin_reception" ON public.student_packages
  FOR UPDATE TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- class_recurrence_rules
DROP POLICY IF EXISTS "recurrence_select_staff" ON public.class_recurrence_rules;
CREATE POLICY "recurrence_select_staff" ON public.class_recurrence_rules
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR instructor_id = public.current_instructor_id()
    )
  );

DROP POLICY IF EXISTS "recurrence_manage_admin_reception" ON public.class_recurrence_rules;
CREATE POLICY "recurrence_manage_admin_reception" ON public.class_recurrence_rules
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- classes
DROP POLICY IF EXISTS "classes_select_role_scoped" ON public.classes;
CREATE POLICY "classes_select_role_scoped" ON public.classes
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "classes_insert_admin_reception" ON public.classes;
CREATE POLICY "classes_insert_admin_reception" ON public.classes
  FOR INSERT TO authenticated
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

DROP POLICY IF EXISTS "classes_update_admin_reception" ON public.classes;
CREATE POLICY "classes_update_admin_reception" ON public.classes
  FOR UPDATE TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- class_enrollments
DROP POLICY IF EXISTS "enrollments_select_role_scoped" ON public.class_enrollments;
CREATE POLICY "enrollments_select_role_scoped" ON public.class_enrollments
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1 FROM public.classes c
          WHERE c.id = class_enrollments.class_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "enrollments_manage_admin_reception" ON public.class_enrollments;
CREATE POLICY "enrollments_manage_admin_reception" ON public.class_enrollments
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- attendances
DROP POLICY IF EXISTS "attendances_select_role_scoped" ON public.attendances;
CREATE POLICY "attendances_select_role_scoped" ON public.attendances
  FOR SELECT TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1 FROM public.classes c
          WHERE c.id = attendances.class_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "attendances_insert_staff_scoped" ON public.attendances;
CREATE POLICY "attendances_insert_staff_scoped" ON public.attendances
  FOR INSERT TO authenticated
  WITH CHECK (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1 FROM public.classes c
          WHERE c.id = attendances.class_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "attendances_update_staff_scoped" ON public.attendances;
CREATE POLICY "attendances_update_staff_scoped" ON public.attendances
  FOR UPDATE TO authenticated
  USING (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1 FROM public.classes c
          WHERE c.id = attendances.class_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  )
  WITH CHECK (
    academy_id = public.current_academy_id()
    AND (
      public.is_admin_or_reception()
      OR (
        public.current_user_role() = 'instructor'
        AND EXISTS (
          SELECT 1 FROM public.classes c
          WHERE c.id = attendances.class_id
            AND c.academy_id = public.current_academy_id()
            AND c.instructor_id = public.current_instructor_id()
        )
      )
    )
  );

-- balance_movements
DROP POLICY IF EXISTS "balance_movements_select_admin_reception" ON public.balance_movements;
CREATE POLICY "balance_movements_select_admin_reception" ON public.balance_movements
  FOR SELECT TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

DROP POLICY IF EXISTS "balance_movements_insert_admin_reception" ON public.balance_movements;
CREATE POLICY "balance_movements_insert_admin_reception" ON public.balance_movements
  FOR INSERT TO authenticated
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- payments
DROP POLICY IF EXISTS "payments_manage_admin_reception" ON public.payments;
CREATE POLICY "payments_manage_admin_reception" ON public.payments
  FOR ALL TO authenticated
  USING (academy_id = public.current_academy_id() AND public.is_admin_or_reception())
  WITH CHECK (academy_id = public.current_academy_id() AND public.is_admin_or_reception());

-- Base table privileges for authenticated role on new tables (RLS enforces exact row & role access)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.academies, public.academy_memberships, public.academy_invitations TO authenticated;
GRANT SELECT ON public.platform_audit_logs TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.academy_settings_id_seq TO authenticated;

-- Revoke anon/PUBLIC from new helper functions
REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO authenticated;

REVOKE ALL ON FUNCTION public.current_academy_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_academy_id() TO authenticated;

REVOKE ALL ON FUNCTION public.create_default_academy_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_academy_has_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_audit_log_mutation() FROM PUBLIC, anon, authenticated;
