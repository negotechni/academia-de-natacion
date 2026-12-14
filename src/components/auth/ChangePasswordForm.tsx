"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, ShieldCheck, Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { SignOutButton } from "./SignOutButton";

export function ChangePasswordForm({
  email,
  mandatory,
}: {
  email: string;
  mandatory: boolean;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("La nueva contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (password !== confirm) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      const { error: rpcErr } = await supabase.rpc("complete_password_change");
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("No se pudo actualizar la contraseña. Intenta nuevamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-8 shadow-2xl border border-white/20">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-1 text-xs font-semibold text-sky-700">
              <Waves className="h-3.5 w-3.5" /> Seguridad de cuenta
            </div>
            <h1 className="text-lg font-bold text-slate-900">
              {mandatory
                ? "Cambio obligatorio de contraseña"
                : "Establecer nueva contraseña"}
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm text-slate-600 leading-relaxed">
          Cuenta: <strong>{email}</strong>.{" "}
          {mandatory
            ? "Debes establecer una contraseña personal nueva antes de acceder al sistema."
            : "Define una contraseña segura de al menos 8 caracteres."}
        </p>

        <div className="mt-4">
          <ToastBanner
            type="error"
            message={error}
            onDismiss={() => setError(null)}
          />
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="newPassword" className="label-field">
              Nueva contraseña *
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="newPassword"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="input-field pl-10 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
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

          <div>
            <label htmlFor="confirmPassword" className="label-field">
              Confirmar contraseña *
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="confirmPassword"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repite tu contraseña"
                className="input-field pl-10 pr-10"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full py-3"
          >
            {loading ? "Guardando..." : "Guardar contraseña y continuar"}
          </button>
        </form>

        <div className="mt-5 flex justify-center">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
