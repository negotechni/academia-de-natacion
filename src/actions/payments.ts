"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, verifyActionRole } from "@/lib/auth";
import type { ActionResult, PaymentStatus } from "@/lib/types";

const paymentSchema = z.object({
  id: z.string().uuid().optional(),
  student_id: z.string().uuid("Selecciona un alumno válido."),
  student_package_id: z.string().uuid().optional().or(z.literal("")),
  amount: z.coerce.number().min(0, "El monto debe ser mayor o igual a cero."),
  payment_date: z.string().min(10, "Fecha de pago inválida."),
  payment_method: z.string().trim().min(2, "Método de pago requerido."),
  status: z.enum(["paid", "pending", "cancelled", "refunded"]).default("paid"),
  reference: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
});

export type PaymentInput = z.infer<typeof paymentSchema>;

export async function savePaymentAction(
  input: PaymentInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del pago.",
    };
  }

  const d = parsed.data;
  const [settings, supabase] = await Promise.all([
    getAcademySettings(auth.ctx.academyId),
    createClient(),
  ]);

  const payload = {
    student_id: d.student_id,
    student_package_id: d.student_package_id || null,
    amount: d.amount,
    currency: settings.currency,
    payment_date: d.payment_date,
    payment_method: d.payment_method,
    status: d.status,
    reference: d.reference || null,
    notes: d.notes || null,
  };

  if (d.id) {
    const { error } = await supabase
      .from("payments")
      .update(payload)
      .eq("id", d.id)
      .eq("academy_id", auth.ctx.academyId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("payments")
      .insert({
        ...payload,
        academy_id: auth.ctx.academyId,
        recorded_by: auth.ctx.userId,
      });
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/pagos");
  revalidatePath(`/alumnos/${d.student_id}`);
  revalidatePath("/dashboard");
  revalidatePath("/reportes");

  return {
    ok: true,
    message: d.id
      ? "Pago actualizado correctamente."
      : "Pago manual registrado correctamente.",
  };
}

export async function updatePaymentStatusAction(
  paymentId: string,
  status: PaymentStatus
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("payments")
    .update({ status })
    .eq("id", paymentId)
    .eq("academy_id", auth.ctx.academyId);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/pagos");
  revalidatePath("/dashboard");
  revalidatePath("/reportes");
  return { ok: true, message: "Estado del pago actualizado." };
}
