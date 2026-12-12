import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type {
  ClassRecurrenceRule,
  ClassSession,
  Instructor,
  Student,
} from "@/lib/types";
import { ClassesClient } from "@/components/classes/ClassesClient";

export const dynamic = "force-dynamic";

export default async function ClassesPage() {
  const ctx = await requireActiveStaff();
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const [classesRes, rulesRes, instructorsRes, studentsRes] = await Promise.all([
    supabase
      .from("classes")
      .select(
        `
        *,
        instructor:instructors(id, full_name),
        enrollments:class_enrollments(
          id, class_id, student_id, status, enrolled_at, cancelled_at, cancellation_reason,
          student:students(id, full_name, level_code, status, balance_minutes, is_minor)
        )
      `
      )
      .order("class_date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(250),

    supabase
      .from("class_recurrence_rules")
      .select("*, instructor:instructors(id, full_name)")
      .order("created_at", { ascending: false }),

    supabase
      .from("instructors")
      .select("id, full_name, is_active")
      .order("full_name", { ascending: true }),

    ctx.role !== "instructor"
      ? supabase
          .from("students")
          .select("id, full_name, level_code, status, balance_minutes")
          .eq("academy_id", ctx.academyId)
          .order("full_name", { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <ClassesClient
      classes={(classesRes.data ?? []) as ClassSession[]}
      recurrenceRules={(rulesRes.data ?? []) as ClassRecurrenceRule[]}
      instructors={(instructorsRes.data ?? []) as Pick<Instructor, "id" | "full_name" | "is_active">[]}
      students={(studentsRes.data ?? []) as Pick<Student, "id" | "full_name" | "level_code" | "status" | "balance_minutes">[]}
      levels={settings.swimming_levels}
      defaultDurationMinutes={settings.default_class_duration_minutes}
      role={ctx.role}
    />
  );
}
