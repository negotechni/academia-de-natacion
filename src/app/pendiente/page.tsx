import { redirect } from "next/navigation";
import { Clock, Waves } from "lucide-react";
import { getAuthContext } from "@/lib/auth";
import { SignOutButton } from "@/components/auth/SignOutButton";

export const dynamic = "force-dynamic";

export default async function PendingApprovalPage() {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  if (ctx.profile.is_active) redirect("/dashboard");

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md card p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <Clock className="h-7 w-7" />
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-sky-700 text-xs font-semibold">
          <Waves className="h-4 w-4" />
          Academia de Natación
        </div>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          Cuenta pendiente de activación
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Hola <strong>{ctx.profile.full_name || ctx.email}</strong>. Tu cuenta
          fue creada correctamente, pero requiere que un{" "}
          <strong>Administrador</strong> la active y asigne tu rol en el módulo{" "}
          <em>Instructores y Usuarios</em>.
        </p>
        <div className="mt-6 flex justify-center">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
