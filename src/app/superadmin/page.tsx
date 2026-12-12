import { createClient } from "@/lib/supabase/server";
import { requireSuperadmin } from "@/lib/auth";
import { isAdminApiConfigured } from "@/lib/supabase/admin";
import type {
  Academy,
  AcademyInvitation,
  AcademyMembership,
  AcademyStats,
  PlatformAuditLog,
  Profile,
} from "@/lib/types";
import { SuperadminClient } from "@/components/superadmin/SuperadminClient";

export const dynamic = "force-dynamic";

export default async function SuperadminPage() {
  const ctx = await requireSuperadmin();
  const supabase = await createClient();

  const [
    academiesRes,
    statsRes,
    profilesRes,
    membershipsRes,
    invitationsRes,
    auditRes,
  ] = await Promise.all([
    supabase
      .from("academies")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase.rpc("superadmin_academy_stats"),
    supabase
      .from("profiles")
      .select("*")
      .order("is_superadmin", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("academy_memberships")
      .select("*, academy:academies(id, name, slug, status)")
      .order("created_at", { ascending: false }),
    supabase
      .from("academy_invitations")
      .select("*, academy:academies(id, name, slug, status)")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("platform_audit_logs")
      .select("*, academy:academies(id, name)")
      .order("created_at", { ascending: false })
      .limit(250),
  ]);

  const statsMap: Record<string, AcademyStats> = {};
  ((statsRes.data ?? []) as AcademyStats[]).forEach((s) => {
    statsMap[s.academy_id] = {
      ...s,
      active_admins: Number(s.active_admins ?? 0),
      active_members: Number(s.active_members ?? 0),
      pending_invitations: Number(s.pending_invitations ?? 0),
      active_students: Number(s.active_students ?? 0),
      total_classes: Number(s.total_classes ?? 0),
    };
  });

  const memberships = (
    (membershipsRes.data ?? []) as Array<
      AcademyMembership & { academy: Academy | Academy[] | null }
    >
  ).map((m) => ({
    ...m,
    academy: (Array.isArray(m.academy) ? m.academy[0] : m.academy) ?? undefined,
  }));

  const invitations = (
    (invitationsRes.data ?? []) as Array<
      AcademyInvitation & { academy: Academy | Academy[] | null }
    >
  ).map((i) => ({
    ...i,
    academy: (Array.isArray(i.academy) ? i.academy[0] : i.academy) ?? undefined,
  }));

  const auditLogs = (
    (auditRes.data ?? []) as Array<
      PlatformAuditLog & { academy: { id: string; name: string } | { id: string; name: string }[] | null }
    >
  ).map((l) => ({
    ...l,
    academy: Array.isArray(l.academy) ? l.academy[0] : l.academy,
  }));

  return (
    <SuperadminClient
      superadminProfile={ctx.profile}
      hasAcademyWorkspace={Boolean(ctx.activeMembership)}
      adminApiConfigured={isAdminApiConfigured()}
      academies={(academiesRes.data ?? []) as Academy[]}
      statsByAcademy={statsMap}
      profiles={(profilesRes.data ?? []) as Profile[]}
      memberships={memberships}
      invitations={invitations}
      auditLogs={auditLogs}
    />
  );
}
