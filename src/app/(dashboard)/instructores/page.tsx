import { createClient } from "@/lib/supabase/server";
import { requireActiveStaff } from "@/lib/auth";
import type { Instructor, Profile } from "@/lib/types";
import { InstructorsClient } from "@/components/instructors/InstructorsClient";

export const dynamic = "force-dynamic";

export default async function InstructorsPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const supabase = await createClient();

  const [instructorsRes, profilesRes, classesRes] = await Promise.all([
    supabase
      .from("instructors")
      .select("*")
      .order("is_active", { ascending: false })
      .order("full_name", { ascending: true }),
    supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: true }),
    supabase
      .from("classes")
      .select("instructor_id")
      .neq("status", "cancelled"),
  ]);

  const classCounts: Record<string, number> = {};
  (classesRes.data ?? []).forEach((c) => {
    if (c.instructor_id) {
      classCounts[c.instructor_id] = (classCounts[c.instructor_id] ?? 0) + 1;
    }
  });

  return (
    <InstructorsClient
      instructors={(instructorsRes.data ?? []) as Instructor[]}
      classCounts={classCounts}
      profiles={(profilesRes.data ?? []) as Profile[]}
      role={ctx.profile.role}
      currentUserId={ctx.userId}
    />
  );
}
