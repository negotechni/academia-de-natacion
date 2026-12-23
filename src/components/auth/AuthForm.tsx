"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Lock, Mail, Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  APP_NAME,
  APP_TAGLINE,
  LAST_ACADEMY_STORAGE_KEY,
} from "@/lib/brand";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { PwaInstallButton } from "@/components/pwa/PwaInstallButton";

const emptySubscribe = () => () => {};
function getStoredAcademyName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LAST_ACADEMY_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function AuthForm({
  mode,
  isInitialSetup,
  initialError = null,
  academyName = null,
}: {
  mode: "login" | "register";
  isInitialSetup: boolean;
  initialError?: string | null;
  academyName?: string | null;
}) {
  const router = useRouter();
  const rememberedAcademy = useSyncExternalStore(
    emptySubscribe,
    getStoredAcademyName,
    () => null
  );
  const displayAcademyName = academyName || rememberedAcademy;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [processingHash, setProcessingHash] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [success, setSuccess] = useState<string | null>(null);

  // Capture Supabase implicit-flow invite/recovery hash fragments (#access_token=...&type=invite|recovery)
  useEffect(() => {
    let active = true;

    async function processHashTokens() {
      if (typeof window === "undefined") return;
      const rawHash = window.location.hash;
      if (!rawHash || rawHash.length < 2) return;

      const params = new URLSearchParams(rawHash.slice(1));
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      const hashType = params.get("type");
      const hashError = params.get("error_description") || params.get("error");

      if (hashError) {
        window.history.replaceState(null, "", window.location.pathname);
        if (!active) return;
        setError(
          `El enlace de invitación o acceso expiró o no es válido (${decodeURIComponent(hashError.replace(/\+/g, " "))}). Solicita un enlace nuevo abajo.`
        );
        return;
      }

      if (accessToken && refreshToken) {
        if (!active) return;
        setProcessingHash(true);
        const supabase = createClient();
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (!active) return;
        if (sessErr) {
          setProcessingHash(false);
          setError(
            "No se pudo activar la sesión del enlace. Solicita un enlace nuevo."
          );
          return;
        }
        window.history.replaceState(null, "", window.location.pathname);
        if (hashType === "invite" || hashType === "recovery") {
          router.replace("/cambiar-contrasena");
        } else {
          router.replace("/");
        }
        router.refresh();
      }
    }

    void processHashTokens();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (recoveryMode) {
      if (!email.trim()) {
        setError("Ingresa tu correo electrónico para enviarte el enlace.");
        return;
      }
      setLoading(true);
      try {
        const supabase = createClient();
        const redirectTo = `${window.location.origin}/auth/callback?next=/cambiar-contrasena`;
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          { redirectTo }
        );
        if (resetErr) {
          setError(resetErr.message);
          return;
        }
        setSuccess(
          "Enlace enviado. Revisa tu correo (y carpeta de spam) para establecer tu contraseña y acceder."
        );
      } catch {
        setError("No se pudo enviar el enlace. Intenta nuevamente.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError("Completa tu correo electrónico y contraseña.");
      return;
    }
    if (mode === "register" && fullName.trim().length < 2) {
      setError("Ingresa tu nombre completo.");
      return;
    }
    if (password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (signInError) {
          setError(
            signInError.message.includes("Invalid login")
              ? "Correo o contraseña incorrectos."
              : signInError.message
          );
          return;
        }
        router.push("/");
        router.refresh();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: { full_name: fullName.trim() },
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) {
          router.push("/");
          router.refresh();
        } else if (
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          setError(
            "Este correo ya tiene una cuenta registrada. Ve a Iniciar sesión (o usa '¿Olvidaste tu contraseña?' si no la recuerdas)."
          );
        } else {
          setSuccess(
            isInitialSetup
              ? "Cuenta de administrador inicial creada. Revisa tu correo si la confirmación por email está activada, o inicia sesión."
              : "Cuenta registrada correctamente. Revisa tu correo de confirmación (y carpeta de spam) para activar tu acceso."
          );
        }
      }
    } catch {
      setError("Ocurrió un error inesperado al conectar con Supabase.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-8 shadow-2xl border border-white/20">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0c2d48] to-sky-600 text-white shadow-xs">
            <Waves className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 truncate">
              {APP_NAME}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              {displayAcademyName
                ? `Bienvenido a ${displayAcademyName}`
                : APP_TAGLINE}
            </p>
          </div>
        </div>

        {processingHash ? (
          <div className="mt-6 rounded-2xl bg-sky-50 border border-sky-200 p-5 text-center space-y-2">
            <p className="text-sm font-semibold text-sky-900">
              Verificando tu enlace de invitación...
            </p>
            <p className="text-xs text-sky-700">
              Te redirigiremos automáticamente en un momento.
            </p>
          </div>
        ) : (
          <>
            {isInitialSetup ? (
              <div className="mt-5 rounded-2xl bg-sky-50 border border-sky-200 p-4 text-xs text-sky-900 leading-relaxed">
                <strong>Configuración inicial detectada:</strong> aún no hay
                usuarios registrados.
              </div>
            ) : null}

            <h2 className="mt-6 text-lg font-bold text-slate-900">
              {recoveryMode
                ? "Establecer o restablecer contraseña"
                : mode === "login"
                  ? displayAcademyName
                    ? `¡Bienvenido a ${displayAcademyName}!`
                    : `Bienvenido a ${APP_NAME}`
                  : "Crear cuenta de personal"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {recoveryMode
                ? "Te enviaremos un enlace seguro a tu correo para definir tu contraseña."
                : mode === "login"
                  ? "Accede con tu correo y contraseña."
                  : "Si recibiste una invitación de una academia, tu acceso se activará automáticamente."}
            </p>

            <div className="mt-5 space-y-3">
              <ToastBanner
                type="error"
                message={error}
                onDismiss={() => setError(null)}
              />
              <ToastBanner type="success" message={success} />
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {!recoveryMode && mode === "register" ? (
                <div>
                  <label htmlFor="fullName" className="label-field">
                    Nombre completo
                  </label>
                  <input
                    id="fullName"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. María González"
                    className="input-field"
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="email" className="label-field">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="email"
                    type="email"
                    required
                    spellCheck={false}
                    autoCapitalize="none"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="personal@academia.com"
                    className="input-field pl-10"
                  />
                </div>
              </div>

              {!recoveryMode ? (
                <div>
                  <label htmlFor="password" className="label-field">
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="input-field pl-10 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? "Ocultar contraseña"
                          : "Mostrar contraseña"
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full py-3"
              >
                {loading
                  ? "Procesando..."
                  : recoveryMode
                    ? "Enviar enlace a mi correo"
                    : mode === "login"
                      ? "Entrar al sistema"
                      : "Crear cuenta"}
              </button>
            </form>

            {mode === "login" ? (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryMode((prev) => !prev);
                    setError(null);
                    setSuccess(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {recoveryMode
                    ? "Volver a iniciar sesión con contraseña"
                    : "¿Primera vez por invitación o olvidaste tu contraseña?"}
                </button>
              </div>
            ) : null}

            <div className="mt-5 pt-4 border-t border-slate-100 text-center text-sm text-slate-600 space-y-3">
              <div>
                {mode === "login" ? (
                  <>
                    ¿No tienes cuenta todavía?{" "}
                    <Link
                      href="/registro"
                      className="font-semibold text-sky-700 hover:underline"
                    >
                      Registrarse
                    </Link>
                  </>
                ) : (
                  <>
                    ¿Ya tienes cuenta?{" "}
                    <Link
                      href="/login"
                      className="font-semibold text-sky-700 hover:underline"
                    >
                      Iniciar sesión
                    </Link>
                  </>
                )}
              </div>
              <div>
                <PwaInstallButton
                  variant="login-link"
                  label="Instalar app en este dispositivo"
                />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
