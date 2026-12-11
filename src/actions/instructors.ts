"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult, UserRole } from "@/lib/types";

const instructorSchema = z.object({
  id: z.string().uuid().optional(),
  profile_id: z.string().uuid().optional().or(z.literal("")),
  full_name: z.string().trim().min(2, "El nombre del instructor es obligatorio."),
  email: z
    .string()
    .trim()
    .email("Correo electrónico inválido.")
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().optional().or(z.literal("")),
  specialties: z.array(z.string().trim()).default([]),
  availability: z.record(z.string(), z.string()).default({}),
  notes: z.string().trim().optional().or(z.literal("")),
  is_active: z.boolean().default(true),
});

export type InstructorInput = z.infer<typeof instructorSchema>;

export async function saveInstructorAction(
  input: InstructorInput
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = instructorSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Revisa los datos del instructor.",
    };
  }

  const d = parsed.data;
  const payload = {
    profile_id: d.profile_id || null,
    full_name: d.full_name,
    email: d.email || null,
    phone: d.phone || null,
    specialties: d.specialties.filter(Boolean),
    availability: d.availability,
    notes: d.notes || null,
    is_active: d.is_active,
  };

  const supabase = await createClient();
  if (d.id) {
    const { error } = await supabase
      .from("instructors")
      .update(payload)
      .eq("id", d.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase.from("instructors").insert(payload);
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/instructores");
  revalidatePath("/clases");
  return {
    ok: true,
    message: d.id
      ? "Instructor actualizado correctamente."
      : "Instructor registrado correctamente.",
  };
}

export async function updateUserAccessAction(input: {
  profile_id: string;
  role: UserRole;
  is_active: boolean;
  full_name?: string;
}): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  if (!["admin", "reception", "instructor"].includes(input.role)) {
    return { ok: false, error: "Rol no válido." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      role: input.role,
      is_active: input.is_active,
      ...(input.full_name !== undefined ? { full_name: input.full_name.trim() } : {}),
    })
    .eq("id", input.profile_id);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/instructores");
  return { ok: true, message: "Permisos de usuario actualizados." };
}
