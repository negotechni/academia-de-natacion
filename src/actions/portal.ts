"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getPlatformAuthContext } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

async function verifyClientOwnership(studentId: string) {
  const ctx = await getPlatformAuthContext();
  if (!ctx) return { ok: false as const, error: "Tu sesión expiró. Inicia sesión nuevamente." };
  if (ctx.sessionRevoked) return { ok: false as const, error: "Tu sesión fue revocada." };
  if (ctx.profile.platform_status === "suspended") {
    return { ok: false as const, error: "Tu cuenta está suspendida." };
  }
  const hasLink = ctx.clientLinks.some((l) => l.student_id === studentId);
  if (!hasLink) {
    return {
      ok: false as const,
      error: "No tienes permisos para operar sobre este perfil de alumno.",
    };
  }
  return { ok: true as const, ctx };
}

export async function clientBookClassAction(
  classId: string,
  studentId: string
): Promise<ActionResult<{ status: string; waitlist_position: number | null }>> {
  const check = await verifyClientOwnership(studentId);
  if (!check.ok) return { ok: false, error: check.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("client_book_class", {
    p_class_id: classId,
    p_student_id: studentId,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as { status: string; waitlist_position: number | null };
  revalidatePath("/portal");
  revalidatePath("/clases");
  revalidatePath("/asistencia");

  return {
    ok: true,
    data: res,
    message:
      res.status === "waitlisted"
        ? `Te apuntaste a la lista de espera en la posición #${res.waitlist_position}.`
        : "Reserva confirmada correctamente.",
  };
}

export async function clientCancelBookingAction(
  classId: string,
  studentId: string,
  reason?: string
): Promise<
  ActionResult<{ status: string; on_time: boolean; penalty_minutes: number }>
> {
  const check = await verifyClientOwnership(studentId);
  if (!check.ok) return { ok: false, error: check.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("client_cancel_booking", {
    p_class_id: classId,
    p_student_id: studentId,
    p_reason: reason?.trim() || null,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as {
    status: string;
    on_time: boolean;
    penalty_minutes: number;
  };
  revalidatePath("/portal");
  revalidatePath("/clases");
  revalidatePath("/asistencia");
  revalidatePath("/alumnos");

  return {
    ok: true,
    data: res,
    message: res.on_time
      ? "Reserva cancelada dentro del plazo permitido. Tu saldo permanece intacto."
      : res.penalty_minutes > 0
        ? `Reserva cancelada fuera de plazo. Según la regla de la academia se descontaron ${res.penalty_minutes} min.`
        : "Reserva cancelada fuera de plazo. Según la regla de la academia conservas tu crédito.",
  };
}

const profileSchema = z.object({
  student_id: z.string().uuid(),
  phone: z.string().trim().optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .email("Correo inválido.")
    .optional()
    .or(z.literal("")),
  emergency_contact: z.string().trim().optional().or(z.literal("")),
  medical_notes: z.string().trim().optional().or(z.literal("")),
});

export async function clientUpdateProfileAction(
  input: z.infer<typeof profileSchema>
): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos del perfil.",
    };
  }

  const check = await verifyClientOwnership(parsed.data.student_id);
  if (!check.ok) return { ok: false, error: check.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("client_update_student_profile", {
    p_student_id: parsed.data.student_id,
    p_phone: parsed.data.phone || null,
    p_email: parsed.data.email || null,
    p_emergency_contact: parsed.data.emergency_contact || null,
    p_medical_notes: parsed.data.medical_notes || null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/portal");
  return { ok: true, message: "Datos de contacto actualizados correctamente." };
}
