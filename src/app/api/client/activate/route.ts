import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

interface ActivateBody {
  token?: unknown;
  password?: unknown;
  fullName?: unknown;
}

function isAlreadyRegisteredError(message: string, code?: string): boolean {
  const lower = message.toLowerCase();
  return (
    code === "email_exists" ||
    lower.includes("already been registered") ||
    lower.includes("already registered") ||
    lower.includes("already exists") ||
    lower.includes("duplicate")
  );
}

/**
 * Instant client account activation for a valid, single-use invitation link (/activar?token=...).
 *
 * Security model:
 * - Validates the 256-bit single-use token (SHA-256 hash), pending status, expiration, and active academy.
 * - The client chooses their own password directly; admins never define or see passwords.
 * - Confirms email immediately on creation so academies enrolling multiple students at once
 *   do not hit Supabase's default 2 emails/hour limit.
 * - Never overwrites a confirmed account's password (returns 409 accountExists).
 * - If an account was left stuck unconfirmed (never verified and never signed in) from an earlier
 *   failed email delivery, holding the valid single-use invitation token allows completing activation.
 * - Does NOT mark the invitation as consumed here; the client immediately signs in and executes
 *   the audited accept_client_invitation RPC under their own authenticated session.
 */
export async function POST(request: Request) {
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        fallback: true,
        error:
          "La activación directa no está habilitada en el servidor todavía.",
      },
      { status: 501 }
    );
  }

  let body: ActivateBody;
  try {
    body = (await request.json()) as ActivateBody;
  } catch {
    return NextResponse.json(
      { error: "Solicitud inválida." },
      { status: 400 }
    );
  }

  const rawToken = typeof body.token === "string" ? body.token.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const fullNameInput =
    typeof body.fullName === "string" ? body.fullName.trim() : "";

  if (rawToken.length < 16 || rawToken.length > 256) {
    return NextResponse.json(
      { error: "Enlace de invitación no válido." },
      { status: 400 }
    );
  }

  if (password.length < 8 || password.length > 128) {
    return NextResponse.json(
      { error: "Tu contraseña debe tener entre 8 y 128 caracteres." },
      { status: 400 }
    );
  }

  const tokenHash = createHash("sha256").update(rawToken).digest("hex");

  const { data: invitation, error: invError } = await admin
    .from("client_invitations")
    .select("id, academy_id, email, full_name, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (invError) {
    return NextResponse.json(
      { error: "No se pudo validar la invitación en este momento." },
      { status: 500 }
    );
  }

  if (!invitation) {
    return NextResponse.json(
      { error: "Enlace de invitación no válido." },
      { status: 404 }
    );
  }

  if (invitation.status === "accepted") {
    return NextResponse.json(
      {
        error:
          "Esta invitación ya fue utilizada. Inicia sesión con tu correo y contraseña.",
      },
      { status: 409 }
    );
  }

  if (invitation.status === "revoked") {
    return NextResponse.json(
      { error: "Esta invitación fue revocada por la academia." },
      { status: 410 }
    );
  }

  const expiresAtMs = new Date(invitation.expires_at).getTime();
  if (
    invitation.status !== "pending" ||
    Number.isNaN(expiresAtMs) ||
    expiresAtMs <= Date.now()
  ) {
    return NextResponse.json(
      {
        error:
          "Este enlace de invitación ya venció. Solicita un nuevo enlace a tu academia.",
      },
      { status: 410 }
    );
  }

  const { data: academy } = await admin
    .from("academies")
    .select("id, status")
    .eq("id", invitation.academy_id)
    .maybeSingle();

  if (!academy || academy.status !== "active") {
    return NextResponse.json(
      { error: "La academia asociada no se encuentra activa en este momento." },
      { status: 403 }
    );
  }

  const invitedEmail = String(invitation.email ?? "").trim().toLowerCase();
  const cleanName = (fullNameInput || invitation.full_name || "").slice(0, 160);

  // First check if this email already exists ONLY as a passwordless invited account
  // (e.g. created via inviteUserByEmail) or a stuck unconfirmed signup that never signed in.
  // NEVER returns a user ID for confirmed accounts that already have a password.
  const { data: pendingUserId } = await admin.rpc(
    "get_activatable_pending_user_id",
    { p_email: invitedEmail }
  );

  if (typeof pendingUserId === "string" && pendingUserId.length > 0) {
    const { data: authLookup } = await admin.auth.admin.getUserById(
      pendingUserId
    );
    const existingAuthUser = authLookup?.user;
    const { error: recoverErr } = await admin.auth.admin.updateUserById(
      pendingUserId,
      {
        password,
        email_confirm: true,
        user_metadata: {
          ...(existingAuthUser?.user_metadata ?? {}),
          ...(cleanName ? { full_name: cleanName } : {}),
        },
      }
    );

    if (recoverErr) {
      return NextResponse.json(
        { error: recoverErr.message || "No se pudo completar la activación de tu cuenta." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { ok: true, email: invitedEmail, completedPendingAccount: true },
      { status: 200 }
    );
  }

  const { error: createErr } = await admin.auth.admin.createUser({
    email: invitedEmail,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: cleanName,
    },
  });

  if (!createErr) {
    return NextResponse.json({ ok: true, email: invitedEmail }, { status: 200 });
  }

  if (!isAlreadyRegisteredError(createErr.message, createErr.code)) {
    return NextResponse.json(
      { error: createErr.message || "No se pudo crear tu cuenta." },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      accountExists: true,
      error: `El correo ${invitedEmail} ya tiene una cuenta registrada. Inicia sesión con tu contraseña para vincular esta invitación (o usa "Enviar enlace de recuperación").`,
    },
    { status: 409 }
  );
}
