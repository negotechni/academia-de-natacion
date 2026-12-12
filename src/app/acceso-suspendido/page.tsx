import { redirect } from "next/navigation";
import { ShieldOff, Waves } from "lucide-react";
import { getPlatformAuthContext } from "@/lib/auth";
import { SignOutButton } from "@/components/auth/SignOutButton";

export const dynamic = "force-dynamic";

export default async function AccountSuspendedPage() {
  const ctx = await getPlatformAuthContext();
  if (!ctx) redirect("/login");
  if (ctx.profile.platform_status === "active") redirect("/");

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md card p-8 text-center border-rose-200">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
          <ShieldOff className="h-7 w-7" />
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-sky-700 text-xs font-semibold">
          <Waves className="h-4 w-4" />
          Acceso restringido
        </div>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          Tu cuenta ha sido suspendida
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          El acceso a la plataforma para <strong>{ctx.email}</strong> se
          encuentra suspendido temporalmente. Contacta al administrador de la
          plataforma para más información.
        </p>
        <div className="mt-6 flex justify-center">
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
