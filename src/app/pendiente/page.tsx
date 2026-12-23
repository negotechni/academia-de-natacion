import { redirect } from "next/navigation";
import { Clock, Waves } from "lucide-react";
import { getPlatformAuthContext } from "@/lib/auth";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { APP_NAME } from "@/lib/brand";

export const dynamic = "force-dynamic";

export default async function PendingApprovalPage() {
  const ctx = await getPlatformAuthContext();
  if (!ctx) redirect("/login");
  if (ctx.sessionRevoked) redirect("/login?error=session_revoked");
  if (ctx.profile.platform_status === "suspended") redirect("/acceso-suspendido");
  if (ctx.profile.must_change_password) redirect("/cambiar-contrasena");
  if (ctx.profile.is_superadmin && !ctx.activeMembership && ctx.clientLinks.length === 0) redirect("/superadmin");
  if (ctx.activeMembership) redirect("/dashboard");
  if (ctx.clientLinks.length > 0) redirect("/portal");
  if (ctx.suspendedAcademy) redirect("/academia-suspendida");

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md card p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <Clock className="h-7 w-7" />
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-sky-700 text-xs font-semibold">
          <Waves className="h-4 w-4" />
          {APP_NAME}
        </div>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          Cuenta pendiente de asignación
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Hola <strong>{ctx.profile.full_name || ctx.email}</strong>. Tu cuenta
          aún no tiene una membresía activa en ninguna academia. Solicita al{" "}
          <strong>Superadministrador</strong> o al{" "}
          <strong>Administrador de tu academia</strong> que te asigne acceso y rol.
        </p>
        <div className="mt-6 flex justify-center">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
