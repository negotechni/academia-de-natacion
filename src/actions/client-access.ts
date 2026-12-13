"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyActionRole } from "@/lib/auth";
import type { ActionResult } from "@/lib/types";

const createInviteSchema = z.object({
  email: z.string().trim().email("Correo electrónico inválido."),
  full_name: z.string().trim().optional().or(z.literal("")),
  relationship: z.string().trim().min(2, "Relación requerida.").default("Titular"),
  student_ids: z
    .array(z.string().uuid())
    .min(1, "Selecciona al menos una ficha de alumno."),
  expires_hours: z.coerce.number().int().min(1).max(336).default(72),
});

async function trySendSupabaseInviteEmail(
  email: string,
  fullName: string | null | undefined,
  rawToken: string
): Promise<boolean> {
  const adminClient = getSupabaseAdminClient();
  if (!adminClient) return false;
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://academia-de-natacion.vercel.app";
  const activationPath = `/activar?token=${encodeURIComponent(rawToken)}`;
  const { error } = await adminClient.auth.admin.inviteUserByEmail(
    email.toLowerCase(),
    {
      redirectTo: `${appUrl}/auth/callback?next=${encodeURIComponent(activationPath)}`,
      data: { full_name: fullName || "" },
    }
  );
  return !error;
}

export async function createClientInvitationAction(
  input: z.infer<typeof createInviteSchema>
): Promise<
  ActionResult<{ activationUrl: string; emailSent: boolean; expiresAt: string }>
> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisa los datos de la invitación.",
    };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_client_invitation", {
    p_email: d.email.toLowerCase(),
    p_full_name: d.full_name || null,
    p_relationship: d.relationship,
    p_student_ids: d.student_ids,
    p_expires_hours: d.expires_hours,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as { raw_token: string; expires_at: string; email: string };
  const emailSent = await trySendSupabaseInviteEmail(
    res.email,
    d.full_name,
    res.raw_token
  );
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://academia-de-natacion.vercel.app";
  const activationUrl = `${appUrl}/activar?token=${res.raw_token}`;

  revalidatePath("/acceso-clientes");
  return {
    ok: true,
    data: { activationUrl, emailSent, expiresAt: res.expires_at },
    message: emailSent
      ? `Invitación segura enviada por correo a ${res.email}. También puedes copiar el enlace de un solo uso abajo.`
      : `Enlace de activación de un solo uso generado para ${res.email}. Compártelo de forma segura con el cliente.`,
  };
}

export async function resendClientInvitationAction(
  invitationId: string
): Promise<ActionResult<{ activationUrl: string; emailSent: boolean }>> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resend_client_invitation", {
    p_invitation_id: invitationId,
    p_expires_hours: 72,
  });

  if (error) return { ok: false, error: error.message };

  const res = data as {
    raw_token: string;
    email: string;
    full_name?: string | null;
  };
  const emailSent = await trySendSupabaseInviteEmail(
    res.email,
    res.full_name,
    res.raw_token
  );
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://academia-de-natacion.vercel.app";
  const activationUrl = `${appUrl}/activar?token=${res.raw_token}`;

  revalidatePath("/acceso-clientes");
  return {
    ok: true,
    data: { activationUrl, emailSent },
    message: emailSent
      ? `Nuevo enlace generado y reenviado por correo a ${res.email} (el enlace anterior quedó invalidado).`
      : `Nuevo enlace de un solo uso generado para ${res.email} (el enlace anterior quedó invalidado).`,
  };
}

export async function revokeClientInvitationAction(
  invitationId: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_client_invitation", {
    p_invitation_id: invitationId,
  });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/acceso-clientes");
  return { ok: true, message: "Invitación revocada correctamente." };
}

export async function reviewRegistrationRequestAction(input: {
  request_id: string;
  decision: "approved" | "rejected";
  student_id?: string;
  create_student?: boolean;
  review_notes?: string;
}): Promise<ActionResult<{ activationUrl?: string; emailSent?: boolean }>> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "review_client_registration_request",
    {
      p_request_id: input.request_id,
      p_decision: input.decision,
      p_student_id: input.student_id || null,
      p_create_student: Boolean(input.create_student),
      p_review_notes: input.review_notes?.trim() || null,
    }
  );

  if (error) return { ok: false, error: error.message };

  const res = data as {
    status: string;
    linked_directly?: boolean;
    raw_token?: string;
    email?: string;
    full_name?: string;
  };

  let activationUrl: string | undefined;
  let emailSent = false;

  if (res.status === "approved" && res.raw_token && res.email) {
    emailSent = await trySendSupabaseInviteEmail(
      res.email,
      res.full_name,
      res.raw_token
    );
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || "https://academia-de-natacion.vercel.app";
    activationUrl = `${appUrl}/activar?token=${res.raw_token}`;
  }

  revalidatePath("/acceso-clientes");
  revalidatePath("/alumnos");

  return {
    ok: true,
    data: { activationUrl, emailSent },
    message:
      input.decision === "rejected"
        ? "Solicitud rechazada correctamente."
        : res.linked_directly
          ? "Solicitud aprobada y cuenta vinculada directamente al alumno."
          : emailSent
            ? "Solicitud aprobada y enlace de activación enviado por correo."
            : "Solicitud aprobada. Copia y comparte el enlace de activación generado abajo.",
  };
}

export async function revokeClientLinkAction(
  linkId: string
): Promise<ActionResult> {
  const auth = await verifyActionRole(["admin", "reception"]);
  if (!auth.ok) return { ok: false, error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("client_student_links")
    .update({ status: "revoked" })
    .eq("id", linkId)
    .eq("academy_id", auth.ctx.academyId);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/acceso-clientes");
  return { ok: true, message: "Vínculo de acceso revocado." };
}
