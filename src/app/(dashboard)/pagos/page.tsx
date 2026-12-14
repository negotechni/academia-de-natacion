import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import type { PaymentRecord, Student, StudentPackage } from "@/lib/types";
import { PaymentsClient } from "@/components/payments/PaymentsClient";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const ctx = await requireActiveStaff(["admin", "reception"]);
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);

  const [paymentsRes, studentsRes, studentPkgsRes] = await Promise.all([
    supabase
      .from("payments")
      .select(
        "*, student:students(id, full_name), student_package:student_packages(id, package_name)"
      )
      .eq("academy_id", ctx.academyId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("students")
      .select("id, full_name")
      .eq("academy_id", ctx.academyId)
      .order("full_name", { ascending: true }),
    supabase
      .from("student_packages")
      .select("id, student_id, package_name, price")
      .eq("academy_id", ctx.academyId)
      .order("assigned_at", { ascending: false })
      .limit(200),
  ]);

  return (
    <PaymentsClient
      payments={(paymentsRes.data ?? []) as PaymentRecord[]}
      students={(studentsRes.data ?? []) as Pick<Student, "id" | "full_name">[]}
      studentPackages={
        (studentPkgsRes.data ?? []) as Pick<
          StudentPackage,
          "id" | "student_id" | "package_name" | "price"
        >[]
      }
      currency={settings.currency}
      paymentMethods={settings.payment_methods}
    />
  );
}
