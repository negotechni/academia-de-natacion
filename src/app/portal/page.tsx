import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireClientPortal } from "@/lib/auth";
import { addDaysISO, todayInTimezoneISO } from "@/lib/format";
import type {
  AttendanceRecord,
  BalanceMovement,
  ClassEnrollment,
  ClientAvailableClass,
  StudentPackage,
} from "@/lib/types";
import { ClientPortalClient } from "@/components/portal/ClientPortalClient";

export const dynamic = "force-dynamic";

function getServerTimestampMs() {
  return Date.now();
}

export default async function ClientPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ alumno?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireClientPortal();
  const supabase = await createClient();

  const activeLink =
    ctx.links.find((l) => l.student_id === params.alumno) ?? ctx.links[0];
  const student = activeLink.student;
  const academy = activeLink.academy;

  const settings = await getAcademySettings(academy.id);
  const today = todayInTimezoneISO(settings.timezone || academy.timezone);
  const until = addDaysISO(today, 60);

  const [classesRes, packagesRes, enrollmentsRes, attendancesRes, movementsRes] =
    await Promise.all([
      supabase.rpc("client_list_available_classes", {
        p_student_id: student.id,
        p_from_date: today,
        p_to_date: until,
      }),
      supabase
        .from("student_packages")
        .select("*")
        .eq("student_id", student.id)
        .order("assigned_at", { ascending: false })
        .limit(20),
      supabase
        .from("class_enrollments")
        .select(
          "*, class:classes(id, title, class_date, start_time, end_time, duration_minutes, level_code, instructor:instructors(id, full_name))"
        )
        .eq("student_id", student.id)
        .order("enrolled_at", { ascending: false })
        .limit(40),
      supabase
        .from("attendances")
        .select(
          "*, class:classes(id, title, class_date, start_time, end_time, duration_minutes, level_code)"
        )
        .eq("student_id", student.id)
        .order("recorded_at", { ascending: false })
        .limit(40),
      supabase
        .from("balance_movements")
        .select("*")
        .eq("student_id", student.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (classesRes.error) {
    console.error(
      "[Portal] Error loading client_list_available_classes:",
      classesRes.error.message
    );
  }

  const availableClasses = (
    (classesRes.data ?? []) as ClientAvailableClass[]
  ).map((c) => ({
    ...c,
    enrolled_count: Number(c.enrolled_count ?? 0),
    waitlist_count: Number(c.waitlist_count ?? 0),
  }));

  const renderedAtMs = getServerTimestampMs();

  return (
    <ClientPortalClient
      key={activeLink.student_id}
      profile={ctx.profile}
      links={ctx.links}
      activeLink={activeLink}
      settings={settings}
      availableClasses={availableClasses}
      packages={(packagesRes.data ?? []) as StudentPackage[]}
      enrollments={(enrollmentsRes.data ?? []) as ClassEnrollment[]}
      attendances={(attendancesRes.data ?? []) as AttendanceRecord[]}
      movements={(movementsRes.data ?? []) as BalanceMovement[]}
      hasStaffAccess={ctx.hasStaffAccess}
      isSuperadmin={ctx.isSuperadmin}
      renderedAtMs={renderedAtMs}
      loadError={classesRes.error?.message ?? null}
    />
  );
}
