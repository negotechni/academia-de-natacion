import { createClient } from "@/lib/supabase/server";
import { requireActiveStaff } from "@/lib/auth";
import type {
  ClientInvitation,
  ClientRegistrationRequest,
  ClientStudentLink,
  Profile,
  Student,
} from "@/lib/types";
import { ClientAccessAdminClient } from "@/components/portal/ClientAccessAdminClient";

export const dynamic = "force-dynamic";

function getServerTimestampMs() {
  return Date.now();
}

export default async function ClientAccessPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const supabase = await createClient();

  const [studentsRes, invitationsRes, requestsRes, linksRes] = await Promise.all([
    supabase
      .from("students")
      .select("id, full_name, email, is_minor, status, level_code")
      .eq("academy_id", ctx.academyId)
      .order("full_name", { ascending: true }),
    supabase
      .from("client_invitations")
      .select("*")
      .eq("academy_id", ctx.academyId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("client_registration_requests")
      .select("*")
      .eq("academy_id", ctx.academyId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("client_student_links")
      .select(
        "*, student:students(id, full_name, status), profile:profiles(id, full_name, email)"
      )
      .eq("academy_id", ctx.academyId)
      .order("created_at", { ascending: false })
      .limit(150),
  ]);

  const links = (
    (linksRes.data ?? []) as Array<
      ClientStudentLink & {
        student: Student | Student[] | null;
        profile: Profile | Profile[] | null;
      }
    >
  ).map((l) => ({
    ...l,
    student: (Array.isArray(l.student) ? l.student[0] : l.student) ?? undefined,
    profile: (Array.isArray(l.profile) ? l.profile[0] : l.profile) ?? undefined,
  }));

  const renderedAtMs = getServerTimestampMs();

  return (
    <ClientAccessAdminClient
      academySlug={ctx.academy.slug}
      academyName={ctx.academy.name}
      renderedAtMs={renderedAtMs}
      students={
        (studentsRes.data ?? []) as Pick<
          Student,
          "id" | "full_name" | "email" | "is_minor" | "status" | "level_code"
        >[]
      }
      invitations={(invitationsRes.data ?? []) as ClientInvitation[]}
      requests={(requestsRes.data ?? []) as ClientRegistrationRequest[]}
      links={links}
    />
  );
}
