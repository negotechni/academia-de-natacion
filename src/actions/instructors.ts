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
  send_invite: z.boolean().optional().default(false),
});

export type InstructorInput = z.infer<typeof instructorSchema>;

async function dispatchAcademyStaffInvite(params: {
  academyId: string;
  email: string;
  fullName?: string | null;
  role: UserRole;
  instructorId?: string | null;
  reason?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  mode?: "assigned_existing" | "invited";
  emailSent?: boolean;
  linkedProfileId?: string | null;
}> {
  const supabase = await createClient();
  const cleanEmail = params.email.trim().toLowerCase();

  const { data, error } = await supabase.rpc("superadmin_create_invitation", {
    p_academy_id: params.academyId,
    p_email: cleanEmail,
    p_full_name: params.fullName?.trim() || null,
    p_role: params.role,
    p_reason:
      params.reason || "Invitación emitida por administrador de academia.",
  });

  if (error) return { ok: false, error: error.message };

  const res = data as {
    mode?: "assigned_existing" | "invited";
    profile_id?: string;
    invitation_id?: string;
  } | null;

  let linkedProfileId: string | null = res?.profile_id ?? null;
  let emailSent = false;

  // Store instructor_id on pending academy_invitations so handle_new_user() auto-links if needed
  if (res?.invitation_id && params.instructorId) {
    await supabase
      .from("academy_invitations")
      .update({ instructor_id: params.instructorId })
      .eq("id", res.invitation_id)
      .eq("academy_id", params.academyId);
  }

  if (res?.mode === "invited") {
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        "https://academia-de-natacion.vercel.app";
      const { data: inviteData, error: inviteErr } =
        await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
          redirectTo: `${appUrl}/auth/callback?next=/cambiar-contrasena`,
          data: { full_name: params.fullName?.trim() || "" },
        });
      if (!inviteErr) {
        emailSent = true;
        if (inviteData.user?.id) {
          linkedProfileId = inviteData.user.id;
          await adminClient
            .from("profiles")
            .update({ must_change_password: true })
            .eq("id", inviteData.user.id);
        }
      }
    }
  }

  // Link instructor record immediately when we already know the profile_id
  if (params.instructorId && linkedProfileId) {
    // Only link if that profile is not already linked to a different instructor in this academy
    const { data: conflict } = await supabase
      .from("instructors")
      .select("id")
      .eq("academy_id", params.academyId)
      .eq("profile_id", linkedProfileId)
      .neq("id", params.instructorId)
      .maybeSingle();

    if (!conflict) {
      await supabase
        .from("instructors")
        .update({
          profile_id: linkedProfileId,
          email: cleanEmail,
        })
        .eq("id", params.instructorId)
        .eq("academy_id", params.academyId);
    }
  }

  return {
    ok: true,
    mode: res?.mode,
    emailSent,
    linkedProfileId,
  };
}

export async function saveInstructorAction(
  input: InstructorInput
): Promise<ActionResult<{ instructorId?: string }>> {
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
  const supabase = await createClient();

  if (d.profile_id) {
    let conflictQuery = supabase
      .from("instructors")
      .select("id, full_name")
      .eq("academy_id", auth.ctx.academyId)
      .eq("profile_id", d.profile_id);
    if (d.id) {
      conflictQuery = conflictQuery.neq("id", d.id);
    }
    const { data: conflict } = await conflictQuery.maybeSingle();
    if (conflict) {
      return {
        ok: false,
        error: `Esa cuenta de usuario ya está vinculada al instructor "${conflict.full_name}". Desvincúlala primero o elige otro usuario.`,
      };
    }
  }

  const cleanEmail = d.email ? d.email.trim().toLowerCase() : null;
  const payload = {
    profile_id: d.profile_id || null,
    full_name: d.full_name,
    email: cleanEmail,
    phone: d.phone || null,
    specialties: d.specialties.filter(Boolean),
    availability: d.availability,
    notes: d.notes || null,
    is_active: d.is_active,
  };

  let instructorId = d.id;

  if (d.id) {
    const { error } = await supabase
      .from("instructors")
      .update(payload)
      .eq("id", d.id)
      .eq("academy_id", auth.ctx.academyId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { data: inserted, error } = await supabase
      .from("instructors")
      .insert({ ...payload, academy_id: auth.ctx.academyId })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };
    instructorId = inserted.id;
  }

  let inviteNote = "";
  if (d.send_invite && !d.profile_id) {
    if (!cleanEmail) {
      return {
        ok: false,
        error:
          "Para enviar una invitación de acceso debes ingresar el correo del instructor.",
      };
    }
    const inv = await dispatchAcademyStaffInvite({
      academyId: auth.ctx.academyId,
      email: cleanEmail,
      fullName: d.full_name,
      role: "instructor",
      instructorId,
      reason: `Invitación automática al registrar/actualizar instructor ${d.full_name}.`,
    });
    if (!inv.ok) {
      revalidatePath("/instructores");
      revalidatePath("/clases");
      return {
        ok: true,
        data: { instructorId },
        message: `Ficha del instructor guardada, pero no se pudo enviar la invitación: ${inv.error}`,
      };
    }
    inviteNote =
      inv.mode === "assigned_existing"
        ? ` Cuenta existente (${cleanEmail}) vinculada automáticamente como Instructor.`
        : inv.emailSent
          ? ` Se envió correo de invitación a ${cleanEmail} y quedó vinculado a esta ficha.`
          : ` Invitación registrada para ${cleanEmail}; al crear su cuenta en /registro se vinculará automáticamente a esta ficha.`;
  }

  revalidatePath("/instructores");
  revalidatePath("/acceso-clientes");
  revalidatePath("/clases");
  return {
    ok: true,
    data: { instructorId },
    message: `${
      d.id
        ? "Instructor actualizado correctamente."
        : "Instructor registrado correctamente."
    }${inviteNote}`,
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
  return {
    ok: true,
    message: "Permisos del miembro actualizados en esta academia.",
  };
}

export async function inviteAcademyMemberAction(input: {
  email: string;
  full_name?: string;
  role: UserRole;
  instructor_id?: string;
  create_instructor?: boolean;
  phone?: string;
  specialties?: string[];
}): Promise<ActionResult<{ instructorId?: string; emailSent?: boolean }>> {
  const auth = await verifyActionRole(["admin"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { ok: false, error: "Ingresa un correo electrónico válido." };
  }

  const supabase = await createClient();
  let targetInstructorId: string | null = input.instructor_id?.trim() || null;
  let resolvedName = input.full_name?.trim() || "";

  if (input.role === "instructor") {
    if (targetInstructorId) {
      const { data: existingInst } = await supabase
        .from("instructors")
        .select("id, full_name, profile_id")
        .eq("id", targetInstructorId)
        .eq("academy_id", auth.ctx.academyId)
        .maybeSingle();

      if (!existingInst) {
        return {
          ok: false,
          error: "El instructor seleccionado no pertenece a esta academia.",
        };
      }
      if (!resolvedName) resolvedName = existingInst.full_name;
    } else if (input.create_instructor) {
      if (resolvedName.length < 2) {
        return {
          ok: false,
          error: "Ingresa el nombre completo para crear la ficha del instructor.",
        };
      }
      const { data: createdInst, error: instErr } = await supabase
        .from("instructors")
        .insert({
          academy_id: auth.ctx.academyId,
          full_name: resolvedName,
          email: cleanEmail,
          phone: input.phone?.trim() || null,
          specialties: (input.specialties ?? []).map((s) => s.trim()).filter(Boolean),
          availability: {},
          is_active: true,
        })
        .select("id")
        .single();
      if (instErr) return { ok: false, error: instErr.message };
      targetInstructorId = createdInst.id;
    }
  }

  const inv = await dispatchAcademyStaffInvite({
    academyId: auth.ctx.academyId,
    email: cleanEmail,
    fullName: resolvedName || null,
    role: input.role,
    instructorId: targetInstructorId,
    reason: targetInstructorId
      ? `Invitación de instructor vinculada a ficha (${resolvedName || cleanEmail}).`
      : "Invitación emitida por administrador de academia.",
  });

  if (!inv.ok) return { ok: false, error: inv.error };

  revalidatePath("/instructores");
  revalidatePath("/acceso-clientes");
  revalidatePath("/clases");

  const linkSuffix = targetInstructorId
    ? " y vinculado a su ficha de instructor"
    : "";

  return {
    ok: true,
    data: {
      instructorId: targetInstructorId ?? undefined,
      emailSent: inv.emailSent,
    },
    message:
      inv.mode === "assigned_existing"
        ? `Usuario ${cleanEmail} agregado a esta academia como ${input.role === "instructor" ? "Instructor" : input.role === "reception" ? "Recepción" : "Administrador"}${linkSuffix}.`
        : inv.emailSent
          ? `Invitación enviada por correo a ${cleanEmail}${linkSuffix}. Al abrir el enlace definirá su contraseña.`
          : `Invitación registrada para ${cleanEmail}${linkSuffix}. Cuando cree su cuenta en /registro quedará activado automáticamente.`,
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
  revalidatePath("/acceso-clientes");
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
