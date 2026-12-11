import { requireActiveStaff, getAcademySettings } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/ui/AppShell";

export const dynamic = "force-dynamic";

export default async function DashboardGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireActiveStaff();
  const [settings, supabase] = await Promise.all([
    getAcademySettings(),
    createClient(),
  ]);

  const { count: demoCount } = await supabase
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("is_demo", true);

  return (
    <AppShell
      profile={ctx.profile}
      academyName={settings.academy_name}
      hasDemoData={(demoCount ?? 0) > 0}
    >
      {children}
    </AppShell>
  );
}
