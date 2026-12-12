import { redirect } from "next/navigation";
import { Ban, Waves } from "lucide-react";
import { getPlatformAuthContext } from "@/lib/auth";
import { SignOutButton } from "@/components/auth/SignOutButton";

export const dynamic = "force-dynamic";

export default async function AcademySuspendedPage() {
  const ctx = await getPlatformAuthContext();
  if (!ctx) redirect("/login");
  if (ctx.profile.platform_status === "suspended") redirect("/acceso-suspendido");
  if (ctx.activeMembership) redirect("/dashboard");
  if (ctx.profile.is_superadmin) redirect("/superadmin");

  const academy = ctx.suspendedAcademy;
  if (!academy) redirect("/pendiente");

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md card p-8 text-center border-amber-200">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <Ban className="h-7 w-7" />
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-sky-700 text-xs font-semibold">
          <Waves className="h-4 w-4" />
          {academy.name}
        </div>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          {academy.status === "archived"
            ? "Academia archivada"
            : "Academia temporalmente suspendida"}
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          El acceso a <strong>{academy.name}</strong> se encuentra bloqueado en
          este momento. Todos los datos e historiales de la academia permanecen
          conservados de forma segura.
        </p>
        {academy.suspended_reason ? (
          <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
            <strong>Motivo:</strong> {academy.suspended_reason}
          </div>
        ) : null}
        <div className="mt-6 flex justify-center">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
