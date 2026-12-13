"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

const ruleItemSchema = z.object({
  label: z.string().trim().min(1),
  deduct: z.boolean(),
  percent: z.coerce.number().int().min(0).max(200),
});

const levelSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9_-]+$/i, "Código de nivel inválido."),
  name: z.string().trim().min(1, "Nombre de nivel requerido."),
  color: z.string().trim().min(4),
  description: z.string().trim().default(""),
});

const settingsSchema = z.object({
  academy_name: z.string().trim().min(2, "Nombre de la academia obligatorio."),
  academy_phone: z.string().trim().optional().or(z.literal("")),
  academy_email: z
    .string()
    .trim()
    .email("Correo de academia inválido.")
    .optional()
    .or(z.literal("")),
  academy_address: z.string().trim().optional().or(z.literal("")),
  timezone: z.string().trim().min(2),
  currency: z.string().trim().min(3).max(5),
  default_class_duration_minutes: z.coerce.number().int().min(15).max(360),
  low_balance_threshold_minutes: z.coerce.number().int().min(0).max(10000),
  expiring_soon_days: z.coerce.number().int().min(1).max(90),
  cancellation_notice_hours: z.coerce.number().int().min(0).max(168),
  allow_negative_balance: z.boolean(),
  enforce_level_compatibility: z.boolean().default(false),
  enable_waitlist: z.boolean().default(true),
  late_cancellation_action: z
    .enum(["consume_credit", "keep_credit"])
    .default("consume_credit"),
  no_show_action: z
    .enum(["consume_credit", "keep_credit"])
    .default("consume_credit"),
  attendance_time_mode: z
    .enum(["scheduled_duration", "actual_minutes"])
    .default("scheduled_duration"),
  cancellation_policy_notes: z.string().trim().optional().or(z.literal("")),
  payment_methods: z.array(z.string().trim().min(1)).min(1),
  swimming_levels: z.array(levelSchema).min(1),
  attendance_deduction_rules: z.object({
    present: ruleItemSchema,
    late: ruleItemSchema,
    absent: ruleItemSchema,
    cancelled_on_time: ruleItemSchema,
    cancelled_late: ruleItemSchema,
    excused: ruleItemSchema,
  }),
});

export type SettingsInput = z.infer<typeof settingsSchema>;

export async function saveAcademySettingsAction(
  input: SettingsInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los campos de configuración.",
    };
  }

  const d = parsed.data;
  try {
    Intl.DateTimeFormat("es", { timeZone: d.timezone });
  } catch {
    return {
      ok: false,
      error: `Zona horaria IANA no válida ("${d.timezone}"). Usa un formato válido como America/Managua, America/Mexico_City o America/Bogota.`,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("academy_settings")
    .update({
      academy_name: d.academy_name,
      academy_phone: d.academy_phone || "",
      academy_email: d.academy_email || "",
      academy_address: d.academy_address || "",
      timezone: d.timezone,
      currency: d.currency.toUpperCase(),
      default_class_duration_minutes: d.default_class_duration_minutes,
      low_balance_threshold_minutes: d.low_balance_threshold_minutes,
      expiring_soon_days: d.expiring_soon_days,
      cancellation_notice_hours: d.cancellation_notice_hours,
      allow_negative_balance: d.allow_negative_balance,
      enforce_level_compatibility: d.enforce_level_compatibility,
      enable_waitlist: d.enable_waitlist,
      late_cancellation_action: d.late_cancellation_action,
      no_show_action: d.no_show_action,
      attendance_time_mode: d.attendance_time_mode,
      cancellation_policy_notes: d.cancellation_policy_notes || "",
      payment_methods: d.payment_methods,
      swimming_levels: d.swimming_levels,
      attendance_deduction_rules: d.attendance_deduction_rules,
      updated_by: auth.ctx.userId,
    })
    .eq("academy_id", auth.ctx.academyId);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/configuracion");
  revalidatePath("/dashboard");
  revalidatePath("/asistencia");
  revalidatePath("/clases");
  revalidatePath("/alumnos");
  revalidatePath("/paquetes");
  revalidatePath("/pagos");
  revalidatePath("/portal");

  return { ok: true, message: "Configuración guardada y aplicada globalmente." };
}

export async function seedDemoDataAction(): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("seed_demo_data");
  if (error) return { ok: false, error: error.message };

  const res = data as { seeded?: boolean; message?: string };
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: res.message ?? "Datos de demostración cargados.",
  };
}

export async function clearDemoDataAction(): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clear_demo_data");
  if (error) return { ok: false, error: error.message };

  const res = data as { cleared?: boolean; message?: string };
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: res.message ?? "Datos de demostración eliminados.",
  };
}
