-- Migration 0002: Role helper functions and Row Level Security (RLS) policies

-- Helper functions (SECURITY DEFINER with pinned search_path to avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true);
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
  JOIN public.profiles p ON p.id = i.profile_id
  WHERE i.profile_id = auth.uid()
    AND p.is_active = true
    AND i.is_active = true
  LIMIT 1;
$$;

-- Safe public check to detect if the system needs its first admin signup (leaks zero user info)
CREATE OR REPLACE FUNCTION public.is_initial_setup_needed()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles);
$$;

GRANT EXECUTE ON FUNCTION public.is_initial_setup_needed() TO anon, authenticated;

-- Enable RLS on all tables
ALTER TABLE public.academy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_recurrence_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.balance_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

-- academy_settings
DROP POLICY IF EXISTS "academy_settings_select_staff" ON public.academy_settings;
CREATE POLICY "academy_settings_select_staff" ON public.academy_settings
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "academy_settings_update_admin" ON public.academy_settings;
CREATE POLICY "academy_settings_update_admin" ON public.academy_settings
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- profiles
DROP POLICY IF EXISTS "profiles_select_self_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_self_or_staff" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin_or_reception());

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- instructors
DROP POLICY IF EXISTS "instructors_select_staff" ON public.instructors;
CREATE POLICY "instructors_select_staff" ON public.instructors
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "instructors_manage_admin" ON public.instructors;
CREATE POLICY "instructors_manage_admin" ON public.instructors
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- students
DROP POLICY IF EXISTS "students_select_staff" ON public.students;
CREATE POLICY "students_select_staff" ON public.students
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1
        FROM public.class_enrollments ce
        JOIN public.classes c ON c.id = ce.class_id
        WHERE ce.student_id = students.id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "students_insert_admin_reception" ON public.students;
CREATE POLICY "students_insert_admin_reception" ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_reception());

DROP POLICY IF EXISTS "students_update_admin_reception" ON public.students;
CREATE POLICY "students_update_admin_reception" ON public.students
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- guardians
DROP POLICY IF EXISTS "guardians_select_staff" ON public.guardians;
CREATE POLICY "guardians_select_staff" ON public.guardians
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1
        FROM public.class_enrollments ce
        JOIN public.classes c ON c.id = ce.class_id
        WHERE ce.student_id = guardians.student_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "guardians_manage_admin_reception" ON public.guardians;
CREATE POLICY "guardians_manage_admin_reception" ON public.guardians
  FOR ALL TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- packages
DROP POLICY IF EXISTS "packages_select_staff" ON public.packages;
CREATE POLICY "packages_select_staff" ON public.packages
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "packages_manage_admin_reception" ON public.packages;
CREATE POLICY "packages_manage_admin_reception" ON public.packages
  FOR ALL TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- student_packages
DROP POLICY IF EXISTS "student_packages_select_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_select_admin_reception" ON public.student_packages
  FOR SELECT TO authenticated
  USING (public.is_admin_or_reception());

DROP POLICY IF EXISTS "student_packages_insert_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_insert_admin_reception" ON public.student_packages
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_reception());

DROP POLICY IF EXISTS "student_packages_update_admin_reception" ON public.student_packages;
CREATE POLICY "student_packages_update_admin_reception" ON public.student_packages
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- class_recurrence_rules
DROP POLICY IF EXISTS "recurrence_select_staff" ON public.class_recurrence_rules;
CREATE POLICY "recurrence_select_staff" ON public.class_recurrence_rules
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR instructor_id = public.current_instructor_id()
  );

DROP POLICY IF EXISTS "recurrence_manage_admin_reception" ON public.class_recurrence_rules;
CREATE POLICY "recurrence_manage_admin_reception" ON public.class_recurrence_rules
  FOR ALL TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- classes
DROP POLICY IF EXISTS "classes_select_role_scoped" ON public.classes;
CREATE POLICY "classes_select_role_scoped" ON public.classes
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND instructor_id = public.current_instructor_id()
    )
  );

DROP POLICY IF EXISTS "classes_insert_admin_reception" ON public.classes;
CREATE POLICY "classes_insert_admin_reception" ON public.classes
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_reception());

DROP POLICY IF EXISTS "classes_update_admin_reception" ON public.classes;
CREATE POLICY "classes_update_admin_reception" ON public.classes
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- class_enrollments
DROP POLICY IF EXISTS "enrollments_select_role_scoped" ON public.class_enrollments;
CREATE POLICY "enrollments_select_role_scoped" ON public.class_enrollments
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = class_enrollments.class_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "enrollments_manage_admin_reception" ON public.class_enrollments;
CREATE POLICY "enrollments_manage_admin_reception" ON public.class_enrollments
  FOR ALL TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());

-- attendances
DROP POLICY IF EXISTS "attendances_select_role_scoped" ON public.attendances;
CREATE POLICY "attendances_select_role_scoped" ON public.attendances
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = attendances.class_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "attendances_insert_staff_scoped" ON public.attendances;
CREATE POLICY "attendances_insert_staff_scoped" ON public.attendances
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = attendances.class_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

DROP POLICY IF EXISTS "attendances_update_staff_scoped" ON public.attendances;
CREATE POLICY "attendances_update_staff_scoped" ON public.attendances
  FOR UPDATE TO authenticated
  USING (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = attendances.class_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  )
  WITH CHECK (
    public.is_admin_or_reception()
    OR (
      public.current_user_role() = 'instructor'
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = attendances.class_id
          AND c.instructor_id = public.current_instructor_id()
      )
    )
  );

-- balance_movements (immutable; read by admin/reception)
DROP POLICY IF EXISTS "balance_movements_select_admin_reception" ON public.balance_movements;
CREATE POLICY "balance_movements_select_admin_reception" ON public.balance_movements
  FOR SELECT TO authenticated
  USING (public.is_admin_or_reception());

DROP POLICY IF EXISTS "balance_movements_insert_admin_reception" ON public.balance_movements;
CREATE POLICY "balance_movements_insert_admin_reception" ON public.balance_movements
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_reception());

-- payments (strictly admin and reception)
DROP POLICY IF EXISTS "payments_manage_admin_reception" ON public.payments;
CREATE POLICY "payments_manage_admin_reception" ON public.payments
  FOR ALL TO authenticated
  USING (public.is_admin_or_reception())
  WITH CHECK (public.is_admin_or_reception());
