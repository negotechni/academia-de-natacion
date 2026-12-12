import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type { Student } from "@/lib/types";
import { StudentsClient } from "@/components/students/StudentsClient";

export const dynamic = "force-dynamic";

export default async function StudentsPage() {
  const ctx = await requireActiveStaff();
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const { data } = await supabase
    .from("students")
    .select("*, guardians(*)")
    .eq("academy_id", ctx.academyId)
    .order("full_name", { ascending: true });

  return (
    <StudentsClient
      students={(data ?? []) as Student[]}
      levels={settings.swimming_levels}
      lowBalanceThreshold={settings.low_balance_threshold_minutes}
      role={ctx.role}
    />
  );
}
