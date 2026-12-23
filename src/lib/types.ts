export type UserRole = "admin" | "reception" | "instructor";

export type AcademyStatus = "active" | "suspended" | "archived";

export type PlatformUserStatus = "active" | "suspended";

export type MembershipStatus = "active" | "suspended" | "revoked";

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type StudentStatus = "active" | "inactive" | "paused";

export type AttendanceStatus =
  | "present"
  | "absent"
  | "late"
  | "cancelled_on_time"
  | "cancelled_late"
  | "excused";

export type MovementType =
  | "purchase_assignment"
  | "consumption"
  | "adjustment"
  | "refund"
  | "expiration";

export type ClassStatus = "scheduled" | "completed" | "cancelled";

export type PaymentStatus = "paid" | "pending" | "failed" | "cancelled" | "refunded";

export interface Academy {
  id: string;
  name: string;
  slug: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  timezone: string;
  currency: string;
  status: AcademyStatus;
  suspended_reason: string | null;
  suspended_at: string | null;
  archived_at: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AcademyMembership {
  id: string;
  academy_id: string;
  profile_id: string;
  role: UserRole;
  status: MembershipStatus;
  invited_by: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
  academy?: Academy;
  profile?: Profile;
}

export interface AcademyInvitation {
  id: string;
  academy_id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  instructor_id?: string | null;
  status: InvitationStatus;
  invited_by: string | null;
  accepted_by: string | null;
  expires_at: string;
  created_at: string;
  academy?: Pick<Academy, "id" | "name" | "slug" | "status">;
}

export interface PlatformAuditLog {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_type:
    | "academy"
    | "user"
    | "membership"
    | "invitation"
    | "security"
    | "settings";
  target_id: string | null;
  target_label: string | null;
  academy_id: string | null;
  reason: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
  academy?: Pick<Academy, "id" | "name"> | null;
}

export interface AcademyStats {
  academy_id: string;
  active_admins: number;
  active_members: number;
  pending_invitations: number;
  active_students: number;
  total_classes: number;
}

export interface AttendanceRuleConfig {
  label: string;
  deduct: boolean;
  percent: number;
}

export type AttendanceDeductionRules = Record<
  AttendanceStatus,
  AttendanceRuleConfig
>;

export interface SwimmingLevel {
  code: string;
  name: string;
  color: string;
  description: string;
}

export interface AcademySettings {
  id: number;
  academy_id: string;
  academy_name: string;
  academy_phone: string | null;
  academy_email: string | null;
  academy_address: string | null;
  timezone: string;
  currency: string;
  default_class_duration_minutes: number;
  low_balance_threshold_minutes: number;
  expiring_soon_days: number;
  cancellation_notice_hours: number;
  allow_negative_balance: boolean;
  enforce_level_compatibility: boolean;
  enable_waitlist: boolean;
  late_cancellation_action: "consume_credit" | "keep_credit";
  no_show_action: "consume_credit" | "keep_credit";
  attendance_time_mode: "scheduled_duration" | "actual_minutes";
  attendance_deduction_rules: AttendanceDeductionRules;
  swimming_levels: SwimmingLevel[];
  payment_methods: string[];
  cancellation_policy_notes: string | null;
  updated_at: string;
}

export interface ClientStudentLink {
  id: string;
  academy_id: string;
  profile_id: string;
  student_id: string;
  relationship: string;
  status: "active" | "revoked";
  verified_via: "invitation" | "request_approval" | "admin_manual";
  created_at: string;
  academy?: Academy;
  student?: Student;
  profile?: Profile;
}

export interface ClientInvitation {
  id: string;
  academy_id: string;
  email: string;
  full_name: string | null;
  relationship: string;
  student_ids: string[];
  status: "pending" | "accepted" | "expired" | "revoked";
  expires_at: string;
  used_at: string | null;
  resend_count: number;
  is_demo: boolean;
  created_at: string;
}

export interface ClientRegistrationRequest {
  id: string;
  academy_id: string;
  profile_id: string | null;
  applicant_name: string;
  applicant_email: string;
  applicant_phone: string | null;
  is_guardian: boolean;
  relationship: string;
  student_name: string;
  student_birth_date: string | null;
  requested_level_code: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  linked_student_id: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  is_demo: boolean;
  created_at: string;
}

export interface ClientAvailableClass {
  id: string;
  title: string;
  class_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  level_code: string;
  capacity: number;
  lane_or_pool: string | null;
  instructor_name: string | null;
  enrolled_count: number;
  waitlist_count: number;
  my_status: "enrolled" | "waitlisted" | "cancelled" | "cancelled_late" | null;
  my_waitlist_position: number | null;
  can_cancel_on_time: boolean;
  cancel_deadline: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  is_superadmin: boolean;
  platform_status: PlatformUserStatus;
  must_change_password: boolean;
  session_revoked_at: string | null;
  active_academy_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Instructor {
  id: string;
  academy_id: string;
  profile_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  specialties: string[];
  availability: Record<string, string>;
  notes: string | null;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface Guardian {
  id: string;
  academy_id: string;
  student_id: string;
  full_name: string;
  relationship: string;
  phone: string;
  email: string | null;
  is_primary: boolean;
  notes: string | null;
  is_demo: boolean;
}

export interface Student {
  id: string;
  academy_id: string;
  full_name: string;
  birth_date: string | null;
  is_minor: boolean;
  email: string | null;
  phone: string | null;
  emergency_contact: string | null;
  level_code: string;
  status: StudentStatus;
  enrolled_at: string;
  medical_notes: string | null;
  notes: string | null;
  balance_minutes: number;
  is_demo: boolean;
  created_at: string;
  guardians?: Guardian[];
}

export interface PackageItem {
  id: string;
  academy_id: string;
  name: string;
  description: string | null;
  total_minutes: number;
  price: number | null;
  validity_days: number | null;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface StudentPackage {
  id: string;
  academy_id: string;
  student_id: string;
  package_id: string | null;
  package_name: string;
  total_minutes: number;
  remaining_minutes: number;
  price: number | null;
  assigned_at: string;
  expires_at: string | null;
  status: "pending_payment" | "active" | "exhausted" | "expired" | "cancelled";
  notes: string | null;
  assigned_by: string | null;
  is_demo: boolean;
  student?: { id: string; full_name: string; balance_minutes: number };
}

export interface BalanceMovement {
  id: string;
  academy_id: string;
  student_id: string;
  student_package_id: string | null;
  attendance_id: string | null;
  movement_type: MovementType;
  delta_minutes: number;
  balance_after_minutes: number;
  reason: string;
  recorded_by: string | null;
  is_demo: boolean;
  created_at: string;
  student?: { id: string; full_name: string };
  recorder?: { id: string; full_name: string; email: string } | null;
}

export interface ClassRecurrenceRule {
  id: string;
  academy_id: string;
  title: string;
  instructor_id: string | null;
  level_code: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  capacity: number;
  lane_or_pool: string | null;
  start_date: string;
  end_date: string | null;
  notes: string | null;
  is_active: boolean;
  is_demo: boolean;
  instructor?: { id: string; full_name: string } | null;
}

export interface ClassSession {
  id: string;
  academy_id: string;
  recurrence_rule_id: string | null;
  title: string;
  class_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  instructor_id: string | null;
  level_code: string;
  capacity: number;
  lane_or_pool: string | null;
  status: ClassStatus;
  is_exception: boolean;
  notes: string | null;
  is_demo: boolean;
  instructor?: { id: string; full_name: string } | null;
  enrollments?: ClassEnrollment[];
  attendances?: AttendanceRecord[];
}

export interface ClassEnrollment {
  id: string;
  academy_id: string;
  class_id: string;
  student_id: string;
  status: "enrolled" | "waitlisted" | "cancelled" | "cancelled_late";
  booked_by_role?: "staff" | "client";
  waitlist_position?: number | null;
  cancelled_within_deadline?: boolean | null;
  penalty_minutes?: number;
  enrolled_at: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  student?: {
    id: string;
    full_name: string;
    level_code: string;
    status: StudentStatus;
    balance_minutes: number;
    is_minor: boolean;
  };
  class?: {
    id: string;
    title: string;
    class_date: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    level_code: string;
    instructor?: { id: string; full_name: string } | null;
  };
}

export interface AttendanceRecord {
  id: string;
  academy_id: string;
  class_id: string;
  student_id: string;
  enrollment_id: string | null;
  status: AttendanceStatus;
  time_mode?: "scheduled_duration" | "actual_minutes";
  actual_minutes?: number | null;
  consumed_minutes: number;
  charged_minutes: number;
  last_movement_id?: string | null;
  notes: string | null;
  recorded_by: string | null;
  recorded_at: string;
  updated_at: string;
  is_demo: boolean;
  recorder?: { id: string; full_name: string; email: string } | null;
  student?: { id: string; full_name: string; balance_minutes: number };
  class?: {
    id: string;
    title: string;
    class_date: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    level_code: string;
    instructor?: { id: string; full_name: string } | null;
  };
}

export interface PaymentRecord {
  id: string;
  academy_id: string;
  student_id: string;
  student_package_id: string | null;
  amount: number;
  currency: string;
  payment_date: string;
  payment_method: string;
  status: PaymentStatus;
  reference: string | null;
  notes: string | null;
  recorded_by: string | null;
  is_demo: boolean;
  created_at: string;
  student?: { id: string; full_name: string };
  student_package?: { id: string; package_name: string } | null;
  recorder?: { id: string; full_name: string } | null;
}

export interface ActionResult<T = void> {
  ok: boolean;
  message?: string;
  error?: string;
  data?: T;
}
