import { createClient } from "@/lib/supabase/server";
import { AuthForm } from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; academia?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  const [{ data: needsSetup }, academyRes] = await Promise.all([
    supabase.rpc("is_initial_setup_needed"),
    params.academia
      ? supabase.rpc("get_public_academy_by_slug", { p_slug: params.academia })
      : Promise.resolve({ data: null }),
  ]);

  const detectedAcademyName =
    (academyRes.data as { name?: string } | null)?.name ?? null;

  const initialError =
    params.error === "session_revoked"
      ? "Tu sesión fue revocada por seguridad. Inicia sesión nuevamente con tus credenciales."
      : params.error === "profile_unavailable"
        ? "No se pudo cargar tu perfil de usuario. Inicia sesión nuevamente."
        : params.error === "auth_callback_pkce"
          ? "El enlace de verificación expiró o fue abierto en un navegador distinto al que lo solicitó. Inicia sesión con tu correo y contraseña o solicita un enlace nuevo abajo."
          : params.error === "auth_callback_expired"
            ? "El enlace del correo ya expiró o ya fue utilizado. Inicia sesión o solicita uno nuevo abajo."
            : params.error === "auth_callback"
              ? "No se pudo completar la verificación del enlace. Inicia sesión con tu correo y contraseña."
              : null;

  return (
    <AuthForm
      mode="login"
      isInitialSetup={Boolean(needsSetup)}
      initialError={initialError}
      academyName={detectedAcademyName}
    />
  );
}
