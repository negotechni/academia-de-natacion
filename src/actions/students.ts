"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

const guardianSchema = z.object({
  id: z.string().uuid().optional(),
  full_name: z.string().trim().min(2, "Nombre del responsable requerido."),
  relationship: z.string().trim().min(2, "Parentesco requerido."),
  phone: z.string().trim().min(5, "Teléfono del responsable requerido."),
  email: z
    .string()
    .trim()
    .email("Correo del responsable inválido.")
    .optional()
    .or(z.literal("")),
  is_primary: z.boolean().default(true),
  notes: z.string().trim().optional().or(z.literal("")),
});

const studentSchema = z.object({
  id: z.string().uuid().optional(),
  full_name: z.string().trim().min(2, "El nombre completo es obligatorio."),
  birth_date: z.string().optional().or(z.literal("")),
  is_minor: z.boolean().default(false),
  email: z
    .string()
    .trim()
    .email("Correo electrónico inválido.")
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().optional().or(z.literal("")),
  emergency_contact: z.string().trim().optional().or(z.literal("")),
  level_code: z.string().trim().min(1, "Selecciona un nivel de natación."),
  status: z.enum(["active", "inactive", "paused"]).default("active"),
  enrolled_at: z.string().min(10, "Fecha de inscripción inválida."),
  medical_notes: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
  guardians: z.array(guardianSchema).default([]),
});

export type StudentInput = z.infer<typeof studentSchema>;

export async function saveStudentAction(
  input: StudentInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los campos del formulario.",
    };
  }

  const data = parsed.data;
  if (data.is_minor && data.guardians.length === 0) {
    return {
      ok: false,
      error:
        "Para alumnos menores de edad debes registrar al menos un responsable con teléfono.",
    };
  }

  const supabase = await createClient();
  const payload = {
    full_name: data.full_name,
    birth_date: data.birth_date || null,
    is_minor: data.is_minor,
    email: data.email || null,
    phone: data.phone || null,
    emergency_contact: data.emergency_contact || null,
    level_code: data.level_code,
    status: data.status,
    enrolled_at: data.enrolled_at,
    medical_notes: data.medical_notes || null,
    notes: data.notes || null,
  };

  let studentId: string;

  if (data.id) {
    studentId = data.id;
    const { error } = await supabase
      .from("students")
      .update(payload)
      .eq("id", studentId)
      .eq("academy_id", auth.ctx.academyId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { data: inserted, error } = await supabase
      .from("students")
      .insert({
        ...payload,
        academy_id: auth.ctx.academyId,
        created_by: auth.ctx.userId,
      })
      .select("id")
      .single();
    if (error || !inserted) {
      return { ok: false, error: error?.message ?? "No se pudo crear el alumno." };
    }
    studentId = inserted.id as string;
  }

  // Sync guardians cleanly if minor or provided
  const { data: existingGuardians } = await supabase
    .from("guardians")
    .select("id")
    .eq("student_id", studentId)
    .eq("academy_id", auth.ctx.academyId);

  const keepIds = new Set(
    data.guardians.map((g) => g.id).filter(Boolean) as string[]
  );
  const toDelete = (existingGuardians ?? [])
    .map((g) => g.id)
    .filter((id) => !keepIds.has(id));

  if (toDelete.length > 0) {
    await supabase
      .from("guardians")
      .delete()
      .in("id", toDelete)
      .eq("academy_id", auth.ctx.academyId);
  }

  for (const g of data.guardians) {
    const gPayload = {
      academy_id: auth.ctx.academyId,
      student_id: studentId,
      full_name: g.full_name,
      relationship: g.relationship,
      phone: g.phone,
      email: g.email || null,
      is_primary: g.is_primary,
      notes: g.notes || null,
    };
    if (g.id) {
      await supabase
        .from("guardians")
        .update(gPayload)
        .eq("id", g.id)
        .eq("academy_id", auth.ctx.academyId);
    } else {
      await supabase.from("guardians").insert(gPayload);
    }
  }

  revalidatePath("/alumnos");
  revalidatePath(`/alumnos/${studentId}`);
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: data.id
      ? "Datos del alumno actualizados correctamente."
      : "Alumno registrado correctamente.",
    data: { id: studentId },
  };
}

export async function toggleStudentStatusAction(
  studentId: string,
  nextStatus: "active" | "inactive" | "paused"
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("students")
    .update({ status: nextStatus })
    .eq("id", studentId)
    .eq("academy_id", auth.ctx.academyId);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/alumnos");
  revalidatePath(`/alumnos/${studentId}`);
  revalidatePath("/dashboard");

  return {
    ok: true,
    message:
      nextStatus === "inactive"
        ? "Alumno desactivado. Todo su historial se conserva intacto."
        : nextStatus === "active"
          ? "Alumno reactivado correctamente."
          : "Alumno marcado en pausa.",
  };
}
