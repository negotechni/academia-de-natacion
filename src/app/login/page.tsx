import { createClient } from "@/lib/supabase/server";
import { AuthForm } from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: needsSetup } = await supabase.rpc("is_initial_setup_needed");

  const initialError =
    params.error === "profile_unavailable"
      ? "No se pudo cargar tu perfil de usuario. Cierra sesión o intenta entrar nuevamente."
      : params.error === "auth_callback"
        ? "No se pudo completar la verificación del enlace. Inicia sesión con tu correo y contraseña."
        : null;

  return (
    <AuthForm
      mode="login"
      isInitialSetup={Boolean(needsSetup)}
      initialError={initialError}
    />
  );
}
