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
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const { count: demoCount } = await supabase
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("academy_id", ctx.academyId)
    .eq("is_demo", true);

  return (
    <AppShell
      profile={ctx.profile}
      academyRole={ctx.role}
      academy={ctx.academy}
      academies={ctx.memberships.map((m) => m.academy)}
      academyName={settings.academy_name || ctx.academy.name}
      hasDemoData={(demoCount ?? 0) > 0}
    >
      {children}
    </AppShell>
  );
}
