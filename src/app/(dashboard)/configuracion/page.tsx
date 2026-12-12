import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import { SettingsClient } from "@/components/settings/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const { count } = await supabase
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("academy_id", ctx.academyId)
    .eq("is_demo", true);

  return (
    <SettingsClient
      settings={settings}
      role={ctx.role}
      hasDemoData={(count ?? 0) > 0}
    />
  );
}
