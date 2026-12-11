"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Mail, Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ToastBanner } from "@/components/ui/ToastBanner";

export function AuthForm({
  mode,
  isInitialSetup,
  initialError = null,
}: {
  mode: "login" | "register";
  isInitialSetup: boolean;
  initialError?: string | null;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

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
        router.push("/dashboard");
        router.refresh();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: { full_name: fullName.trim() },
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) {
          router.push("/dashboard");
          router.refresh();
        } else {
          setSuccess(
            isInitialSetup
              ? "Cuenta de administrador inicial creada. Revisa tu correo si la confirmación por email está activada, o inicia sesión."
              : "Cuenta registrada correctamente. Revisa tu correo de confirmación y solicita a un administrador que active tu rol."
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
      <div className="w-full max-w-md rounded-3xl bg-white p-7 sm:p-8 shadow-2xl border border-white/20">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            <Waves className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Academia de Natación
            </h1>
            <p className="text-xs text-slate-500">
              Sistema de administración diaria
            </p>
          </div>
        </div>

        {isInitialSetup ? (
          <div className="mt-5 rounded-2xl bg-sky-50 border border-sky-200 p-4 text-xs text-sky-900 leading-relaxed">
            <strong>Configuración inicial detectada:</strong> aún no hay
            usuarios registrados. La primera cuenta que se cree obtendrá
            automáticamente el rol de <strong>Administrador</strong> activo.
          </div>
        ) : null}

        <h2 className="mt-6 text-lg font-bold text-slate-900">
          {mode === "login"
            ? "Iniciar sesión"
            : isInitialSetup
              ? "Crear administrador inicial"
              : "Solicitar cuenta de personal"}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {mode === "login"
            ? "Accede con tu correo y contraseña del personal."
            : isInitialSetup
              ? "Registra la cuenta principal para administrar la academia."
              : "Al registrarte, un administrador activará tu cuenta y asignará tu rol."}
        </p>

        <div className="mt-5 space-y-3">
          <ToastBanner type="error" message={error} onDismiss={() => setError(null)} />
          <ToastBanner type="success" message={success} />
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === "register" ? (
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
              <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="personal@academia.com"
                className="input-field pl-10"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="label-field">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="password"
                type="password"
                required
                minLength={6}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="input-field pl-10"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full py-3"
          >
            {loading
              ? "Procesando..."
              : mode === "login"
                ? "Entrar al sistema"
                : "Crear cuenta"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-slate-600">
          {mode === "login" ? (
            <>
              ¿No tienes cuenta todavía?{" "}
              <Link
                href="/registro"
                className="font-semibold text-sky-700 hover:underline"
              >
                {isInitialSetup ? "Crear administrador inicial" : "Registrarse"}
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
      </div>
    </div>
  );
}
