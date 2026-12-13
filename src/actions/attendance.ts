"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult, AttendanceStatus } from "@/lib/types";

const attendanceEntrySchema = z.object({
  student_id: z.string().uuid(),
  status: z.enum([
    "present",
    "absent",
    "late",
    "cancelled_on_time",
    "cancelled_late",
    "excused",
  ]),
  notes: z.string().trim().optional().or(z.literal("")),
  custom_minutes: z.number().int().min(0).nullable().optional(),
  time_mode: z
    .enum(["scheduled_duration", "actual_minutes"])
    .default("scheduled_duration"),
  actual_minutes: z.number().int().min(0).nullable().optional(),
});

const batchAttendanceSchema = z.object({
  class_id: z.string().uuid(),
  mark_class_completed: z.boolean().default(false),
  entries: z
    .array(attendanceEntrySchema)
    .min(1, "No hay alumnos para registrar."),
});

export interface AttendanceBatchItem {
  student_id: string;
  status: AttendanceStatus;
  notes?: string;
  custom_minutes?: number | null;
  time_mode?: "scheduled_duration" | "actual_minutes";
  actual_minutes?: number | null;
}

export async function saveClassAttendanceBatchAction(input: {
  class_id: string;
  mark_class_completed?: boolean;
  entries: AttendanceBatchItem[];
}): Promise<
  ActionResult<{
    saved: number;
    ledgerUpdates: number;
    errors: string[];
  }>
> {
  const auth = await verifyActionRole(["admin", "reception", "instructor"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = batchAttendanceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Datos de asistencia inválidos.",
    };
  }

  const supabase = await createClient();
  let saved = 0;
  let ledgerUpdates = 0;
  const errors: string[] = [];

  for (const entry of parsed.data.entries) {
    const { data, error } = await supabase.rpc("record_attendance", {
      p_class_id: parsed.data.class_id,
      p_student_id: entry.student_id,
      p_status: entry.status,
      p_notes: entry.notes || null,
      p_custom_minutes:
        auth.ctx.role === "instructor" ? null : entry.custom_minutes ?? null,
      p_time_mode: entry.time_mode ?? "scheduled_duration",
      p_actual_minutes:
        entry.time_mode === "actual_minutes"
          ? entry.actual_minutes ?? null
          : null,
    });

    if (error) {
      errors.push(error.message);
    } else {
      saved += 1;
      const r = data as { ledger_updated?: boolean } | null;
      if (r?.ledger_updated) ledgerUpdates += 1;
    }
  }

  if (
    parsed.data.mark_class_completed &&
    errors.length === 0 &&
    auth.ctx.role !== "instructor"
  ) {
    await supabase
      .from("classes")
      .update({ status: "completed" })
      .eq("id", parsed.data.class_id)
      .eq("academy_id", auth.ctx.academyId);
  }

  revalidatePath("/asistencia");
  revalidatePath("/clases");
  revalidatePath("/alumnos");
  revalidatePath("/paquetes");
  revalidatePath("/dashboard");
  revalidatePath("/portal");

  if (errors.length > 0 && saved === 0) {
    return { ok: false, error: errors.join(" | ") };
  }

  const msg =
    errors.length > 0
      ? `Se guardaron ${saved} registros (${ledgerUpdates} movimiento(s) de saldo), pero hubo errores: ${errors.join(" | ")}`
      : `Asistencia guardada para ${saved} alumno(s). ${
          ledgerUpdates > 0
            ? `Se registraron ${ledgerUpdates} movimiento(s) en el historial de saldo.`
            : "Sin cambios adicionales en saldos (protección contra doble cobro activa)."
        }`;

  return {
    ok: errors.length === 0,
    message: msg,
    error: errors.length > 0 ? msg : undefined,
    data: { saved, ledgerUpdates, errors },
  };
}
