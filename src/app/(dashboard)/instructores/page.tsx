import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type {
  AcademyInvitation,
  AcademyMembership,
  Instructor,
  Profile,
} from "@/lib/types";
import { InstructorsClient } from "@/components/instructors/InstructorsClient";

export const dynamic = "force-dynamic";

export default async function InstructorsPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const [instructorsRes, membershipsRes, invitationsRes, classesRes] =
    await Promise.all([
      supabase
        .from("instructors")
        .select("*")
        .eq("academy_id", ctx.academyId)
        .order("is_active", { ascending: false })
        .order("full_name", { ascending: true }),
      supabase
        .from("academy_memberships")
        .select("*, profile:profiles(*)")
        .eq("academy_id", ctx.academyId)
        .order("created_at", { ascending: true }),
      ctx.role === "admin"
        ? supabase
            .from("academy_invitations")
            .select("*")
            .eq("academy_id", ctx.academyId)
            .eq("status", "pending")
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      supabase
        .from("classes")
        .select("instructor_id")
        .eq("academy_id", ctx.academyId)
        .neq("status", "cancelled"),
    ]);

  const classCounts: Record<string, number> = {};
  (classesRes.data ?? []).forEach((c) => {
    if (c.instructor_id) {
      classCounts[c.instructor_id] = (classCounts[c.instructor_id] ?? 0) + 1;
    }
  });

  const memberships = (
    (membershipsRes.data ?? []) as Array<
      AcademyMembership & { profile: Profile | Profile[] | null }
    >
  )
    .map((m) => ({
      ...m,
      profile: Array.isArray(m.profile) ? m.profile[0] : m.profile,
    }))
    .filter((m): m is AcademyMembership & { profile: Profile } =>
      Boolean(m.profile)
    );

  return (
    <InstructorsClient
      instructors={(instructorsRes.data ?? []) as Instructor[]}
      classCounts={classCounts}
      memberships={memberships}
      invitations={(invitationsRes.data ?? []) as AcademyInvitation[]}
      role={ctx.role}
      currentUserId={ctx.userId}
      academyName={settings.academy_name || ctx.academy.name}
    />
  );
}
