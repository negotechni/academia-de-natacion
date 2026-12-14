"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

const packageSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2, "Nombre del paquete requerido."),
  description: z.string().trim().optional().or(z.literal("")),
  total_minutes: z.coerce
    .number()
    .int()
    .min(15, "El paquete debe tener al menos 15 minutos.")
    .max(60000, "Cantidad de minutos demasiado grande."),
  price: z
    .union([z.coerce.number().min(0, "El precio no puede ser negativo."), z.literal(""), z.null()])
    .optional(),
  validity_days: z
    .union([z.coerce.number().int().min(1, "La vigencia debe ser mayor a 0 días."), z.literal(""), z.null()])
    .optional(),
  is_active: z.boolean().default(true),
});

export type PackageInput = z.infer<typeof packageSchema>;

export async function savePackageAction(
  input: PackageInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = packageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del paquete.",
    };
  }

  const d = parsed.data;
  const payload = {
    name: d.name,
    description: d.description || null,
    total_minutes: d.total_minutes,
    price: d.price === "" || d.price === undefined ? null : d.price,
    validity_days:
      d.validity_days === "" || d.validity_days === undefined
        ? null
        : d.validity_days,
    is_active: d.is_active,
  };

  const supabase = await createClient();
  if (d.id) {
    const { error } = await supabase
      .from("packages")
      .update(payload)
      .eq("id", d.id)
      .eq("academy_id", auth.ctx.academyId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("packages")
      .insert({ ...payload, academy_id: auth.ctx.academyId });
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/paquetes");
  return {
    ok: true,
    message: d.id ? "Paquete actualizado." : "Paquete creado en el catálogo.",
  };
}

const assignSchema = z.object({
  student_id: z.string().uuid("Selecciona un alumno válido."),
  package_id: z.string().uuid("Selecciona un paquete válido."),
  expires_at: z.string().optional().or(z.literal("")),
  custom_price: z
    .union([z.coerce.number().min(0), z.literal(""), z.null()])
    .optional(),
  notes: z.string().trim().optional().or(z.literal("")),
  record_payment: z.boolean().default(false),
  payment_method: z.string().trim().default("Efectivo"),
  payment_reference: z.string().trim().optional().or(z.literal("")),
  payment_status: z.enum(["paid", "pending"]).default("paid"),
});

export type AssignPackageInput = z.infer<typeof assignSchema>;

export async function assignPackageAction(
  input: AssignPackageInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de asignación.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assign_package_to_student", {
    p_student_id: d.student_id,
    p_package_id: d.package_id,
    p_expires_at: d.expires_at || null,
    p_custom_price:
      d.custom_price === "" || d.custom_price === undefined
        ? null
        : d.custom_price,
    p_notes: d.notes || null,
    p_record_payment: d.record_payment,
    p_payment_method: d.payment_method,
    p_payment_reference: d.payment_reference || null,
    p_payment_status: d.payment_status,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as { activated?: boolean } | null;

  revalidatePath("/paquetes");
  revalidatePath("/alumnos");
  revalidatePath(`/alumnos/${d.student_id}`);
  revalidatePath("/pagos");
  revalidatePath("/dashboard");
  revalidatePath("/reportes");
  revalidatePath("/portal");

  return {
    ok: true,
    message:
      res?.activated === false
        ? "Paquete registrado como Pendiente de pago. El saldo se acreditará automáticamente cuando confirmes el pago en Pagos."
        : d.record_payment
          ? "Paquete asignado, saldo actualizado y pago registrado."
          : "Paquete asignado y saldo actualizado correctamente.",
  };
}

const adjustSchema = z.object({
  student_id: z.string().uuid("Selecciona un alumno válido."),
  delta_minutes: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, "Los minutos deben ser distintos de cero."),
  movement_type: z.enum(["adjustment", "refund", "expiration"]),
  reason: z
    .string()
    .trim()
    .min(3, "Describe el motivo del ajuste (mínimo 3 caracteres)."),
  student_package_id: z.string().uuid().optional().or(z.literal("")),
});

export type AdjustBalanceInput = z.infer<typeof adjustSchema>;

export async function adjustBalanceAction(
  input: AdjustBalanceInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos de ajuste inválidos.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("adjust_student_balance", {
    p_student_id: d.student_id,
    p_delta_minutes: d.delta_minutes,
    p_movement_type: d.movement_type,
    p_reason: d.reason,
    p_student_package_id: d.student_package_id || null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/paquetes");
  revalidatePath("/alumnos");
  revalidatePath(`/alumnos/${d.student_id}`);
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: "Movimiento de saldo registrado en el historial inmutable.",
  };
}

export async function processExpiredPackagesAction(): Promise<
  ActionResult<{ expired_packages: number; expired_minutes: number }>
> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("process_expired_packages");
  if (error) return { ok: false, error: error.message };

  const result = data as { expired_packages: number; expired_minutes: number };
  revalidatePath("/paquetes");
  revalidatePath("/alumnos");
  revalidatePath("/dashboard");

  return {
    ok: true,
    data: result,
    message:
      result.expired_packages === 0
        ? "No se encontraron paquetes vencidos pendientes de procesar."
        : `Se procesaron ${result.expired_packages} paquete(s) vencido(s) (${result.expired_minutes} min vencidos).`,
  };
}
