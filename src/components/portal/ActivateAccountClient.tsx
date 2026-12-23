"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Waves,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/format";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { APP_NAME } from "@/lib/brand";

export interface InvitationInspection {
  valid: boolean;
  status: "pending" | "accepted" | "expired" | "revoked" | "invalid";
  academy_name?: string;
  academy_status?: string;
  email?: string;
  full_name?: string | null;
  relationship?: string;
  student_names?: string[];
  expires_at?: string;
  account_exists?: boolean;
  needs_password?: boolean;
}

export function ActivateAccountClient({
  token,
  inspection,
  currentUserEmail,
  emailLinkExpired = false,
}: {
  token: string;
  inspection: InvitationInspection;
  currentUserEmail: string | null;
  emailLinkExpired?: boolean;
}) {
  const router = useRouter();
  const [authMode, setAuthMode] = useState<"signup" | "login">(
    inspection.account_exists ? "login" : "signup"
  );
  const [fullName, setFullName] = useState(inspection.full_name ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(
    emailLinkExpired && inspection.valid
      ? "Tu enlace del correo ya había expirado, pero tu invitación sigue activa. Crea tu contraseña aquí abajo para entrar al instante."
      : null
  );

  const invitedEmail = (inspection.email ?? "").toLowerCase();
  const signedInAsInvited =
    Boolean(currentUserEmail) &&
    currentUserEmail?.toLowerCase() === invitedEmail;
  const signedInNeedsPassword =
    signedInAsInvited && Boolean(inspection.needs_password);

  // Handle Supabase implicit hash token if redirected directly from invite email
  useEffect(() => {
    let active = true;
    async function captureHash() {
      if (typeof window === "undefined") return;
      const hash = window.location.hash;
      if (!hash || hash.length < 2) return;
      const params = new URLSearchParams(hash.slice(1));
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      if (accessToken && refreshToken) {
        const supabase = createClient();
        await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (!active) return;
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`
        );
        router.refresh();
      }
    }
    void captureHash();
    return () => {
      active = false;
    };
  }, [router]);

  async function acceptNow() {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc("accept_client_invitation", {
        p_raw_token: token,
      });
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      router.push("/portal");
      router.refresh();
    } catch {
      setError("No se pudo completar la activación. Intenta nuevamente.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSetPasswordAndAccept(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (password.length < 8) {
      setError("Tu contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error: updateErr } = await supabase.auth.updateUser({
        password,
        data: fullName.trim() ? { full_name: fullName.trim() } : undefined,
      });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      const { error: rpcErr } = await supabase.rpc("accept_client_invitation", {
        p_raw_token: token,
      });
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      router.push("/portal");
      router.refresh();
    } catch {
      setError("No se pudo guardar tu contraseña y activar el acceso.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAuthAndActivate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (password.length < 8) {
      setError("Tu contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (authMode === "signup" && password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (authMode === "signup") {
        // Prefer instant server-validated activation via single-use invitation token
        // (avoids waiting for confirmation email when SUPABASE_SERVICE_ROLE_KEY is configured).
        const activateRes = await fetch("/api/client/activate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token,
            password,
            fullName: fullName.trim() || inspection.full_name || "",
          }),
        });

        const activateJson = (await activateRes.json().catch(() => ({}))) as {
          ok?: boolean;
          fallback?: boolean;
          accountExists?: boolean;
          error?: string;
        };

        if (activateRes.ok && activateJson.ok) {
          const { error: signInErr } = await supabase.auth.signInWithPassword({
            email: invitedEmail,
            password,
          });
          if (signInErr) {
            setError(
              "Tu cuenta fue creada, pero no pudimos iniciar sesión automáticamente. Cambia a 'Ya tengo cuenta' e inicia sesión."
            );
            setAuthMode("login");
            return;
          }
          const { error: rpcErr } = await supabase.rpc(
            "accept_client_invitation",
            { p_raw_token: token }
          );
          if (rpcErr) {
            setError(rpcErr.message);
            return;
          }
          router.push("/portal");
          router.refresh();
          return;
        }

        if (activateJson.accountExists) {
          setAuthMode("login");
          setError(
            activateJson.error ||
              "Este correo ya tiene una cuenta. Inicia sesión con tu contraseña para vincular esta invitación."
          );
          return;
        }

        if (!activateJson.fallback && activateRes.status !== 501) {
          setError(
            activateJson.error ||
              "No se pudo completar la activación con este enlace."
          );
          return;
        }

        // Graceful fallback when SUPABASE_SERVICE_ROLE_KEY is not configured yet:
        // standard Supabase Auth email verification signup (uses Custom SMTP).
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
          `/activar?token=${token}`
        )}`;
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: invitedEmail,
          password,
          options: {
            emailRedirectTo: redirectTo,
            data: { full_name: fullName.trim() || inspection.full_name || "" },
          },
        });

        if (signUpErr) {
          if (signUpErr.message.toLowerCase().includes("already registered")) {
            setAuthMode("login");
            setError(
              "Este correo ya tiene una cuenta. Inicia sesión con tu contraseña para vincular esta invitación."
            );
            return;
          }
          setError(signUpErr.message);
          return;
        }

        if (data.session) {
          const { error: rpcErr } = await supabase.rpc(
            "accept_client_invitation",
            { p_raw_token: token }
          );
          if (rpcErr) {
            setError(rpcErr.message);
            return;
          }
          router.push("/portal");
          router.refresh();
          return;
        }

        // Supabase returns an empty identities array (without error and without sending any email)
        // when the email is already registered and confirmed in auth.users.
        const isExistingConfirmedAccount =
          Boolean(data.user) &&
          Array.isArray(data.user?.identities) &&
          data.user.identities.length === 0;

        if (isExistingConfirmedAccount) {
          setAuthMode("login");
          setError(
            `El correo ${invitedEmail} ya tiene una cuenta registrada. Inicia sesión con tu contraseña para activar este enlace (o pulsa "¿Olvidaste tu contraseña?" abajo).`
          );
          return;
        }

        setInfo(
          `Enviamos un correo de verificación a ${invitedEmail}. Revisa tu bandeja de entrada o spam y abre el enlace para completar la activación.`
        );
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: invitedEmail,
          password,
        });
        if (signInErr) {
          setError(
            "Contraseña incorrecta o correo aún sin confirmar. Verifica tu contraseña o usa 'Restablecer contraseña' abajo."
          );
          return;
        }
        const { error: rpcErr } = await supabase.rpc(
          "accept_client_invitation",
          { p_raw_token: token }
        );
        if (rpcErr) {
          setError(rpcErr.message);
          return;
        }
        router.push("/portal");
        router.refresh();
      }
    } catch {
      setError("Error de conexión al activar tu cuenta.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSendPasswordReset() {
    setError(null);
    setInfo(null);
    setResetSending(true);
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        `/activar?token=${token}`
      )}`;
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        invitedEmail,
        { redirectTo }
      );
      if (resetErr) {
        setError(resetErr.message);
        return;
      }
      setInfo(
        `Enviamos un enlace de recuperación a ${invitedEmail}. Ábrelo para entrar y completar la activación.`
      );
    } catch {
      setError("No se pudo enviar el correo de recuperación.");
    } finally {
      setResetSending(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white p-5 sm:p-8 shadow-2xl border border-white/20 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            <Waves className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              {APP_NAME} · Portal de Clientes
            </p>
            <h1 className="text-xl font-bold text-slate-900">
              {inspection.academy_name
                ? `¡Bienvenido a ${inspection.academy_name}!`
                : "Activación de cuenta"}
            </h1>
          </div>
        </div>

        {!inspection.valid ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center space-y-3">
            {inspection.status === "expired" ? (
              <Clock className="h-8 w-8 text-amber-600 mx-auto" />
            ) : inspection.status === "accepted" ? (
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
            ) : (
              <XCircle className="h-8 w-8 text-rose-600 mx-auto" />
            )}
            <h2 className="text-base font-bold text-slate-900">
              {inspection.status === "expired"
                ? "Enlace de activación vencido"
                : inspection.status === "accepted"
                  ? "Esta invitación ya fue utilizada"
                  : inspection.status === "revoked"
                    ? "Invitación revocada"
                    : "Enlace de invitación no válido"}
            </h2>
            <p className="text-sm text-slate-600">
              {inspection.status === "accepted"
                ? "Tu cuenta ya fue activada anteriormente. Inicia sesión para entrar a tu portal."
                : "Solicita al administrador de tu academia que te reenvíe un nuevo enlace seguro de un solo uso."}
            </p>
            <div className="pt-2">
              <Link href="/login" className="btn-primary">
                Ir a iniciar sesión
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 space-y-2 text-xs text-sky-950">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ShieldCheck className="h-4 w-4 text-sky-700" />
                Invitación verificada de un solo uso
              </div>
              <p>
                Correo invitado: <strong>{inspection.email}</strong> (
                {inspection.relationship})
              </p>
              <p>
                Perfil(es) de alumno a vincular:{" "}
                <strong>
                  {(inspection.student_names ?? []).join(", ") || "Alumno"}
                </strong>
              </p>
              {inspection.expires_at ? (
                <p className="text-[11px] text-sky-800">
                  Válida hasta: {formatDateTime(inspection.expires_at)}
                </p>
              ) : null}
            </div>

            <ToastBanner
              type="error"
              message={error}
              onDismiss={() => setError(null)}
            />
            <ToastBanner type="success" message={info} />

            {signedInNeedsPassword ? (
              <form onSubmit={handleSetPasswordAndAccept} className="space-y-4">
                <p className="text-sm text-slate-600">
                  ¡Tu correo <strong>{currentUserEmail}</strong> ya fue
                  verificado! Crea tu contraseña personal para activar tu acceso
                  y poder volver a entrar cuando quieras.
                </p>

                <div>
                  <label className="label-field">Tu nombre completo</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nombre y apellido"
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="label-field">
                    Crea tu contraseña (mín. 8 caracteres) *
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Solo tú conoces esta contraseña"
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

                <div>
                  <label className="label-field">Confirmar contraseña *</label>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repite tu contraseña"
                    className="input-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full py-3"
                >
                  <UserCheck className="h-4 w-4" />
                  {loading
                    ? "Activando acceso..."
                    : "Guardar contraseña y entrar al portal"}
                </button>
              </form>
            ) : signedInAsInvited ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600">
                  Has iniciado sesión con <strong>{currentUserEmail}</strong>.
                  Pulsa el botón para confirmar la vinculación y entrar al portal.
                </p>
                <button
                  type="button"
                  onClick={acceptNow}
                  disabled={loading}
                  className="btn-primary w-full py-3"
                >
                  <UserCheck className="h-4 w-4" />
                  {loading
                    ? "Activando acceso..."
                    : "Confirmar activación y entrar al portal"}
                </button>
              </div>
            ) : currentUserEmail ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-3">
                <p>
                  Actualmente tienes sesión abierta con{" "}
                  <strong>{currentUserEmail}</strong>, pero esta invitación es
                  exclusiva para <strong>{inspection.email}</strong>. Cierra
                  sesión para activar con el correo invitado.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const supabase = createClient();
                    await supabase.auth.signOut();
                    router.refresh();
                  }}
                  className="btn-secondary text-xs"
                >
                  Cerrar sesión actual
                </button>
              </div>
            ) : (
              <form onSubmit={handleAuthAndActivate} className="space-y-4">
                <div className="flex gap-2 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setAuthMode("signup")}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                      authMode === "signup"
                        ? "bg-white text-sky-700 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    Soy nuevo (crear mi contraseña)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("login")}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                      authMode === "login"
                        ? "bg-white text-sky-700 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    Ya tengo cuenta
                  </button>
                </div>

                {authMode === "signup" ? (
                  <div>
                    <label className="label-field">Tu nombre completo</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nombre y apellido"
                      className="input-field"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="label-field">Correo verificado</label>
                  <input
                    type="email"
                    disabled
                    value={invitedEmail}
                    className="input-field bg-slate-100 text-slate-600"
                  />
                </div>

                <div>
                  <label className="label-field">
                    {authMode === "signup"
                      ? "Crea tu propia contraseña (mín. 8 caracteres) *"
                      : "Tu contraseña *"}
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Solo tú conoces esta contraseña"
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

                {authMode === "signup" ? (
                  <div>
                    <label className="label-field">
                      Confirmar contraseña *
                    </label>
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite tu contraseña"
                      className="input-field"
                    />
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full py-3"
                >
                  {loading
                    ? "Procesando..."
                    : authMode === "signup"
                      ? "Crear cuenta y activar acceso"
                      : "Iniciar sesión y vincular invitación"}
                </button>

                {authMode === "login" ? (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      disabled={resetSending}
                      onClick={() => void handleSendPasswordReset()}
                      className="text-xs font-semibold text-sky-700 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {resetSending
                        ? "Enviando enlace de recuperación..."
                        : "¿No recuerdas tu contraseña? Enviar enlace de recuperación"}
                    </button>
                  </div>
                ) : null}
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
