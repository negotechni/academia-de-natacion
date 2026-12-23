"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifySuperadminAction } from "@/lib/auth";
import type {
  AcademyStatus,
  ActionResult,
  MembershipStatus,
  PlatformUserStatus,
  UserRole,
} from "@/lib/types";

const createAcademySchema = z.object({
  name: z.string().trim().min(2, "Nombre de academia obligatorio."),
  slug: z
    .string()
    .trim()
    .min(2, "Identificador (slug) obligatorio.")
    .regex(/^[a-z0-9-]+$/i, "El slug solo puede contener letras, números y guiones."),
  contact_email: z
    .string()
    .trim()
    .email("Correo de contacto inválido.")
    .optional()
    .or(z.literal("")),
  contact_phone: z.string().trim().optional().or(z.literal("")),
  address: z.string().trim().optional().or(z.literal("")),
  timezone: z.string().trim().min(2).default("America/Mexico_City"),
  currency: z.string().trim().min(3).max(5).default("USD"),
  notes: z.string().trim().optional().or(z.literal("")),
  initial_admin_email: z
    .string()
    .trim()
    .email("Correo de administrador inicial inválido.")
    .optional()
    .or(z.literal("")),
  initial_admin_name: z.string().trim().optional().or(z.literal("")),
});

export async function superadminCreateAcademyAction(
  input: z.infer<typeof createAcademySchema>
): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = createAcademySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la academia.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_create_academy", {
    p_name: d.name,
    p_slug: d.slug.toLowerCase(),
    p_contact_email: d.contact_email || "",
    p_contact_phone: d.contact_phone || "",
    p_address: d.address || "",
    p_timezone: d.timezone,
    p_currency: d.currency.toUpperCase(),
    p_notes: d.notes || null,
    p_initial_admin_email: d.initial_admin_email || null,
    p_initial_admin_name: d.initial_admin_name || null,
  });

  if (error) return { ok: false, error: error.message };

  // If initial admin email was provided and server admin API is available, send invite email
  let emailInviteNote = "";
  if (d.initial_admin_email) {
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const { data: exists } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("email", d.initial_admin_email)
        .maybeSingle();

      if (!exists) {
        const appUrl =
          process.env.NEXT_PUBLIC_APP_URL ||
          "https://academia-de-natacion.vercel.app";
        const { data: invData, error: invErr } =
          await adminClient.auth.admin.inviteUserByEmail(
            d.initial_admin_email.toLowerCase(),
            {
              redirectTo: `${appUrl}/auth/callback?next=/cambiar-contrasena`,
              data: { full_name: d.initial_admin_name || "" },
            }
          );
        if (!invErr) {
          emailInviteNote = ` Se envió correo de invitación a ${d.initial_admin_email}.`;
          if (invData.user?.id) {
            await adminClient
              .from("profiles")
              .update({ must_change_password: true })
              .eq("id", invData.user.id);
          }
        }
      }
    }
  }

  revalidatePath("/superadmin");
  return {
    ok: true,
    message: `Academia "${d.name}" creada correctamente.${emailInviteNote}`,
  };
}

const updateAcademySchema = z.object({
  academy_id: z.string().uuid(),
  name: z.string().trim().min(2, "Nombre obligatorio."),
  contact_email: z
    .string()
    .trim()
    .email("Correo inválido.")
    .optional()
    .or(z.literal("")),
  contact_phone: z.string().trim().optional().or(z.literal("")),
  address: z.string().trim().optional().or(z.literal("")),
  timezone: z.string().trim().min(2),
  currency: z.string().trim().min(3).max(5),
  notes: z.string().trim().optional().or(z.literal("")),
});

export async function superadminUpdateAcademyAction(
  input: z.infer<typeof updateAcademySchema>
): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = updateAcademySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la academia.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_update_academy", {
    p_academy_id: d.academy_id,
    p_name: d.name,
    p_contact_email: d.contact_email || "",
    p_contact_phone: d.contact_phone || "",
    p_address: d.address || "",
    p_timezone: d.timezone,
    p_currency: d.currency.toUpperCase(),
    p_notes: d.notes || null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/superadmin");
  return { ok: true, message: "Academia actualizada y registrada en auditoría." };
}

export async function superadminSetAcademyStatusAction(input: {
  academy_id: string;
  status: AcademyStatus;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  if (!input.reason || input.reason.trim().length < 3) {
    return {
      ok: false,
      error: "Debes indicar un motivo de auditoría (mínimo 3 caracteres).",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_set_academy_status", {
    p_academy_id: input.academy_id,
    p_status: input.status,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/superadmin");
  const label =
    input.status === "suspended"
      ? "Academia suspendida. El acceso quedó bloqueado conservando todos sus datos."
      : input.status === "archived"
        ? "Academia archivada (eliminación lógica) y registrada en auditoría."
        : "Academia reactivada correctamente.";
  return { ok: true, message: label };
}

export async function superadminDeleteEmptyAcademyAction(input: {
  academy_id: string;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  if (!input.reason || input.reason.trim().length < 3) {
    return { ok: false, error: "Debes indicar un motivo para auditoría." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_delete_empty_academy", {
    p_academy_id: input.academy_id,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/superadmin");
  return {
    ok: true,
    message: "Academia vacía eliminada definitivamente y registrada en auditoría.",
  };
}

const inviteOrCreateUserSchema = z.object({
  academy_id: z.string().uuid("Selecciona una academia válida."),
  email: z.string().trim().email("Correo electrónico inválido."),
  full_name: z.string().trim().min(2, "Nombre completo obligatorio."),
  role: z.enum(["admin", "reception", "instructor"]),
  mode: z.enum(["invite", "temp_password"]).default("invite"),
  temp_password: z.string().optional().or(z.literal("")),
  reason: z.string().trim().optional().or(z.literal("")),
});

export async function superadminInviteOrCreateUserAction(
  input: z.infer<typeof inviteOrCreateUserSchema>
): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = inviteOrCreateUserSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los campos del formulario.",
    };
  }

  const d = parsed.data;
  const cleanEmail = d.email.toLowerCase();
  const supabase = await createClient();

  if (d.mode === "temp_password") {
    if (!d.temp_password || d.temp_password.length < 8) {
      return {
        ok: false,
        error:
          "La contraseña temporal debe tener al menos 8 caracteres y exigirá cambio en el primer acceso.",
      };
    }

    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      return {
        ok: false,
        error:
          "Para crear cuentas con contraseña temporal debes configurar el secreto de servidor SUPABASE_SERVICE_ROLE_KEY en Vercel. Mientras tanto, usa el modo Invitación.",
      };
    }

    // Create pending invitation first so trigger assigns academy + role automatically
    const { data: invRes, error: invRpcErr } = await supabase.rpc(
      "superadmin_create_invitation",
      {
        p_academy_id: d.academy_id,
        p_email: cleanEmail,
        p_full_name: d.full_name,
        p_role: d.role,
        p_reason:
          d.reason || "Creación de perfil con contraseña temporal por superadmin.",
      }
    );
    if (invRpcErr) return { ok: false, error: invRpcErr.message };

    const invMode = (invRes as { mode?: string } | null)?.mode;
    if (invMode === "assigned_existing") {
      revalidatePath("/superadmin");
      return {
        ok: true,
        message: `La cuenta ${cleanEmail} ya existía y fue asignada a la academia con rol ${d.role}.`,
      };
    }

    const { error: createErr } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password: d.temp_password,
      email_confirm: true,
      user_metadata: { full_name: d.full_name },
      app_metadata: { must_change_password: true },
    });

    if (createErr) {
      return { ok: false, error: createErr.message };
    }

    revalidatePath("/superadmin");
    return {
      ok: true,
      message: `Usuario ${cleanEmail} creado y asignado a la academia. Se exigirá cambio de contraseña obligatorio al primer inicio de sesión.`,
    };
  }

  // Standard invitation flow
  const { data, error } = await supabase.rpc("superadmin_create_invitation", {
    p_academy_id: d.academy_id,
    p_email: cleanEmail,
    p_full_name: d.full_name,
    p_role: d.role,
    p_reason: d.reason || "Invitación emitida por superadmin.",
  });

  if (error) return { ok: false, error: error.message };

  const res = data as { mode?: string } | null;
  let emailSent = false;
  if (res?.mode === "invited") {
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        "https://academia-de-natacion.vercel.app";
      const { data: emailData, error: emailErr } =
        await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
          redirectTo: `${appUrl}/auth/callback?next=/cambiar-contrasena`,
          data: { full_name: d.full_name },
        });
      if (!emailErr) {
        emailSent = true;
        if (emailData.user?.id) {
          await adminClient
            .from("profiles")
            .update({ must_change_password: true })
            .eq("id", emailData.user.id);
        }
      }
    }
  }

  revalidatePath("/superadmin");
  return {
    ok: true,
    message:
      res?.mode === "assigned_existing"
        ? `Usuario existente ${cleanEmail} asignado a la academia correctamente.`
        : emailSent
          ? `Invitación enviada por correo de Supabase Auth a ${cleanEmail}.`
          : `Invitación preautorizada guardada para ${cleanEmail}. Al registrarse en /registro se activará automáticamente en la academia con el rol asignado.`,
  };
}

export async function superadminUpsertMembershipAction(input: {
  academy_id: string;
  profile_id: string;
  role: UserRole;
  status: MembershipStatus;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_upsert_membership", {
    p_academy_id: input.academy_id,
    p_profile_id: input.profile_id,
    p_role: input.role,
    p_status: input.status,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/superadmin");
  return { ok: true, message: "Membresía actualizada y registrada en auditoría." };
}

export async function superadminSetUserPlatformStatusAction(input: {
  profile_id: string;
  platform_status: PlatformUserStatus;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_set_user_platform_status", {
    p_profile_id: input.profile_id,
    p_platform_status: input.platform_status,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };

  if (input.platform_status === "suspended") {
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      await adminClient.auth.admin
        .signOut(input.profile_id, "global")
        .catch(() => {});
    }
  }

  revalidatePath("/superadmin");
  return {
    ok: true,
    message:
      input.platform_status === "suspended"
        ? "Usuario suspendido globalmente y sesiones invalidadas."
        : "Usuario reactivado en la plataforma.",
  };
}

export async function superadminRevokeSessionsAction(input: {
  profile_id: string;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_revoke_user_sessions", {
    p_profile_id: input.profile_id,
    p_reason: input.reason.trim(),
  });

  if (error) return { ok: false, error: error.message };

  const adminClient = getSupabaseAdminClient();
  if (adminClient) {
    await adminClient.auth.admin
      .signOut(input.profile_id, "global")
      .catch(() => {});
  }

  revalidatePath("/superadmin");
  return {
    ok: true,
    message:
      "Sesiones revocadas correctamente. El usuario deberá volver a iniciar sesión.",
  };
}

export async function superadminRevokeInvitationAction(input: {
  invitation_id: string;
  reason: string;
}): Promise<ActionResult> {
  const auth = await verifySuperadminAction();
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("superadmin_revoke_invitation", {
    p_invitation_id: input.invitation_id,
    p_reason: input.reason.trim() || "Invitación revocada por superadmin.",
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/superadmin");
  return { ok: true, message: "Invitación revocada y registrada en auditoría." };
}
