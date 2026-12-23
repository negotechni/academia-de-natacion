"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult, MembershipStatus, UserRole } from "@/lib/types";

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
      .eq("id", d.id)
      .eq("academy_id", auth.ctx.academyId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("instructors")
      .insert({ ...payload, academy_id: auth.ctx.academyId });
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

export async function updateAcademyMemberAction(input: {
  membership_id: string;
  role: UserRole;
  status: MembershipStatus;
}): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("academy_admin_update_member", {
    p_membership_id: input.membership_id,
    p_role: input.role,
    p_status: input.status,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/instructores");
  return { ok: true, message: "Permisos del miembro actualizados en esta academia." };
}

export async function inviteAcademyMemberAction(input: {
  email: string;
  full_name?: string;
  role: UserRole;
}): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { ok: false, error: "Ingresa un correo electrónico válido." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("superadmin_create_invitation", {
    p_academy_id: auth.ctx.academyId,
    p_email: cleanEmail,
    p_full_name: input.full_name?.trim() || null,
    p_role: input.role,
    p_reason: "Invitación emitida por administrador de academia.",
  });

  if (error) return { ok: false, error: error.message };

  const res = data as { mode?: string } | null;
  let emailSent = false;
  if (res?.mode === "invited") {
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL || "https://academia-de-natacion.vercel.app";
      const { data: inviteData, error: inviteErr } =
        await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
          redirectTo: `${appUrl}/auth/callback?next=/cambiar-contrasena`,
          data: { full_name: input.full_name?.trim() || "" },
        });
      if (!inviteErr) {
        emailSent = true;
        if (inviteData.user?.id) {
          await adminClient
            .from("profiles")
            .update({ must_change_password: true })
            .eq("id", inviteData.user.id);
        }
      }
    }
  }

  revalidatePath("/instructores");
  return {
    ok: true,
    message:
      res?.mode === "assigned_existing"
        ? `Usuario ${cleanEmail} agregado a esta academia con el rol seleccionado.`
        : emailSent
          ? `Invitación enviada por correo a ${cleanEmail}.`
          : `Invitación registrada para ${cleanEmail}. Cuando se registre en /registro quedará activado automáticamente en esta academia.`,
  };
}

export async function revokeAcademyInvitationAction(
  invitationId: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_revoke_invitation", {
    p_invitation_id: invitationId,
    p_reason: "Invitación revocada por administrador de academia.",
  });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/instructores");
  return { ok: true, message: "Invitación revocada." };
}

export async function switchActiveAcademyAction(
  academyId: string
): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("switch_active_academy", {
    p_academy_id: academyId,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true, message: "Academia activa cambiada." };
}
