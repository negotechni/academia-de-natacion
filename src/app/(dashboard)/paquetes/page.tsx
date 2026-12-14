import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type {
  BalanceMovement,
  PackageItem,
  Student,
  StudentPackage,
} from "@/lib/types";
import { PackagesClient } from "@/components/packages/PackagesClient";

export const dynamic = "force-dynamic";

export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<{ alumno?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const [packagesRes, studentsRes, studentPkgsRes, movementsRes] =
    await Promise.all([
      supabase
        .from("packages")
        .select("*")
        .eq("academy_id", ctx.academyId)
        .order("is_active", { ascending: false })
        .order("total_minutes", { ascending: true }),
      supabase
        .from("students")
        .select("id, full_name, status, balance_minutes, is_demo")
        .eq("academy_id", ctx.academyId)
        .order("full_name", { ascending: true }),
      supabase
        .from("student_packages")
        .select("*, student:students(id, full_name, balance_minutes)")
        .eq("academy_id", ctx.academyId)
        .order("assigned_at", { ascending: false })
        .limit(100),
      supabase
        .from("balance_movements")
        .select(
          "*, student:students(id, full_name), recorder:profiles(id, full_name, email)"
        )
        .eq("academy_id", ctx.academyId)
        .order("created_at", { ascending: false })
        .limit(150),
    ]);

  return (
    <PackagesClient
      packages={(packagesRes.data ?? []) as PackageItem[]}
      students={(studentsRes.data ?? []) as Pick<Student, "id" | "full_name" | "status" | "balance_minutes" | "is_demo">[]}
      studentPackages={(studentPkgsRes.data ?? []) as StudentPackage[]}
      movements={(movementsRes.data ?? []) as BalanceMovement[]}
      currency={settings.currency}
      paymentMethods={settings.payment_methods}
      lowBalanceThreshold={settings.low_balance_threshold_minutes}
      initialStudentId={params.alumno}
    />
  );
}
