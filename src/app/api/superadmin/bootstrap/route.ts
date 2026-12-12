import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const SUPERADMIN_EMAIL = "negotechni@gmail.com";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Secure one-time bootstrap endpoint to invite the initial platform superadmin
 * (negotechni@gmail.com) via Supabase Auth without hardcoding any passwords.
 *
 * Requires server-only secrets configured directly in Vercel / Supabase:
 * - SUPERADMIN_BOOTSTRAP_SECRET
 * - SUPABASE_SERVICE_ROLE_KEY
 */
export async function POST(request: Request) {
  const expectedSecret = process.env.SUPERADMIN_BOOTSTRAP_SECRET;
  if (!expectedSecret || expectedSecret.length < 16) {
    return NextResponse.json(
      {
        error:
          "SUPERADMIN_BOOTSTRAP_SECRET no está configurado en las variables secretas del servidor.",
      },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !safeCompare(token, expectedSecret)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "SUPABASE_SERVICE_ROLE_KEY no está configurado en el servidor.",
      },
      { status: 503 }
    );
  }

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;

  // Check if negotechni@gmail.com already exists
  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id, email, is_superadmin")
    .ilike("email", SUPERADMIN_EMAIL)
    .maybeSingle();

  if (existingProfile) {
    await admin
      .from("profiles")
      .update({
        is_superadmin: true,
        platform_status: "active",
        is_active: true,
      })
      .eq("id", existingProfile.id);

    return NextResponse.json({
      ok: true,
      status: "already_exists",
      message: `La cuenta ${SUPERADMIN_EMAIL} ya existe y está confirmada como superadministrador activo.`,
    });
  }

  const { data, error } = await admin.auth.admin.inviteUserByEmail(
    SUPERADMIN_EMAIL,
    {
      redirectTo: `${appUrl}/auth/callback?next=/cambiar-contrasena`,
      data: { full_name: "Superadministrador NegoTech" },
    }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (data.user?.id) {
    await admin.auth.admin.updateUserById(data.user.id, {
      app_metadata: { must_change_password: true },
    });
    await admin
      .from("profiles")
      .update({
        is_superadmin: true,
        platform_status: "active",
        is_active: true,
        must_change_password: true,
      })
      .eq("id", data.user.id);
  }

  return NextResponse.json({
    ok: true,
    status: "invited",
    message: `Invitación segura enviada a ${SUPERADMIN_EMAIL}. Deberá definir su contraseña al aceptar el enlace.`,
  });
}
