import Link from "next/link";
import { Waves } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { SwimmingLevel } from "@/lib/types";
import { RegistrationRequestForm } from "@/components/portal/RegistrationRequestForm";

export const dynamic = "force-dynamic";

export default async function PublicAcademyRequestPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_public_academy_by_slug", {
    p_slug: slug,
  });

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="card p-8 max-w-md text-center space-y-4">
          <Waves className="h-10 w-10 text-sky-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">
            Academia no disponible
          </h1>
          <p className="text-sm text-slate-600">
            El enlace de registro solicitado no corresponde a una academia activa.
          </p>
          <Link href="/login" className="btn-primary">
            Ir al inicio de sesión
          </Link>
        </div>
      </div>
    );
  }

  const academy = data as {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    cancellation_notice_hours: number;
    cancellation_policy_notes: string | null;
    swimming_levels: SwimmingLevel[];
  };

  return <RegistrationRequestForm academy={academy} />;
}
