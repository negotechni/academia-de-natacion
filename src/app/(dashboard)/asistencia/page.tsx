import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type { ClassSession } from "@/lib/types";
import { AttendanceClient } from "@/components/attendance/AttendanceClient";

export const dynamic = "force-dynamic";

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ clase?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireActiveStaff();
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const { data } = await supabase
    .from("classes")
    .select(
      `
      *,
      instructor:instructors(id, full_name),
      enrollments:class_enrollments(
        id, class_id, student_id, status, enrolled_at,
        student:students(id, full_name, level_code, status, balance_minutes, is_minor)
      ),
      attendances(
        id, class_id, student_id, status, consumed_minutes, charged_minutes, notes, recorded_at,
        student:students(id, full_name, balance_minutes)
      )
    `
    )
    .neq("status", "cancelled")
    .order("class_date", { ascending: false })
    .order("start_time", { ascending: true })
    .limit(80);

  return (
    <AttendanceClient
      classes={(data ?? []) as ClassSession[]}
      rules={settings.attendance_deduction_rules}
      levels={settings.swimming_levels}
      allowNegativeBalance={settings.allow_negative_balance}
      role={ctx.role}
      initialClassId={params.clase}
    />
  );
}
