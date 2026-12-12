import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type {
  AttendanceRecord,
  ClassSession,
  PaymentRecord,
  Student,
  StudentPackage,
} from "@/lib/types";
import { ReportsClient } from "@/components/reports/ReportsClient";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const [attRes, stuRes, spRes, payRes, clsRes] = await Promise.all([
    supabase
      .from("attendances")
      .select(
        `
        *,
        student:students(id, full_name, balance_minutes),
        class:classes(id, title, class_date, start_time, end_time, duration_minutes, level_code, instructor:instructors(id, full_name))
      `
      )
      .order("recorded_at", { ascending: false })
      .limit(400),
    supabase
      .from("students")
      .select("*")
      .order("balance_minutes", { ascending: true }),
    supabase
      .from("student_packages")
      .select("*, student:students(id, full_name, balance_minutes)")
      .order("assigned_at", { ascending: false })
      .limit(400),
    supabase
      .from("payments")
      .select(
        "*, student:students(id, full_name), student_package:student_packages(id, package_name)"
      )
      .order("payment_date", { ascending: false })
      .limit(400),
    supabase
      .from("classes")
      .select(
        "*, instructor:instructors(id, full_name), attendances(id, status)"
      )
      .order("class_date", { ascending: false })
      .limit(400),
  ]);

  return (
    <ReportsClient
      attendances={(attRes.data ?? []) as AttendanceRecord[]}
      students={(stuRes.data ?? []) as Student[]}
      studentPackages={(spRes.data ?? []) as StudentPackage[]}
      payments={(payRes.data ?? []) as PaymentRecord[]}
      classes={(clsRes.data ?? []) as ClassSession[]}
      levels={settings.swimming_levels}
      currency={settings.currency}
      lowBalanceThreshold={settings.low_balance_threshold_minutes}
    />
  );
}
