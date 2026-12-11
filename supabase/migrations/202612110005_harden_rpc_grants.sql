-- Migration 0005: Harden EXECUTE grants on SECURITY DEFINER functions (revoke anon/PUBLIC access)

-- Trigger functions should never be directly callable via PostgREST RPC
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profile_privilege_fields() FROM PUBLIC, anon, authenticated;

-- RLS helper functions: authenticated only (needed for RLS evaluation)
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_active_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin_or_reception() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_or_reception() TO authenticated;

REVOKE ALL ON FUNCTION public.current_instructor_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_instructor_id() TO authenticated;

-- Business RPCs: authenticated only (each enforces internal role checks)
REVOKE ALL ON FUNCTION public.assign_package_to_student(uuid, uuid, date, numeric, text, boolean, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_package_to_student(uuid, uuid, date, numeric, text, boolean, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.adjust_student_balance(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_student_balance(uuid, integer, text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.process_expired_packages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_expired_packages() TO authenticated;

REVOKE ALL ON FUNCTION public.enroll_student_in_class(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_student_in_class(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_class_enrollment(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_class_enrollment(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.generate_recurring_classes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_recurring_classes(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.record_attendance(uuid, uuid, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_attendance(uuid, uuid, text, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.seed_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_demo_data() TO authenticated;

REVOKE ALL ON FUNCTION public.clear_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_demo_data() TO authenticated;
