import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { AcademySettings, Profile, UserRole } from "./types";

export interface AuthContext {
  userId: string;
  email: string;
  profile: Profile;
  instructorId: string | null;
}

export const DEFAULT_SETTINGS: AcademySettings = {
  id: 1,
  academy_name: "Academia de Natación",
  academy_phone: "",
  academy_email: "",
  academy_address: "",
  timezone: "America/Mexico_City",
  currency: "USD",
  default_class_duration_minutes: 60,
  low_balance_threshold_minutes: 120,
  expiring_soon_days: 7,
  cancellation_notice_hours: 12,
  allow_negative_balance: false,
  attendance_deduction_rules: {
    present: { label: "Presente", deduct: true, percent: 100 },
    late: { label: "Tarde", deduct: true, percent: 100 },
    absent: { label: "Ausente", deduct: true, percent: 100 },
    cancelled_on_time: {
      label: "Cancelación a tiempo",
      deduct: false,
      percent: 0,
    },
    cancelled_late: {
      label: "Cancelación tardía",
      deduct: true,
      percent: 100,
    },
    excused: { label: "Justificada", deduct: false, percent: 0 },
  },
  swimming_levels: [
    {
      code: "infantil",
      name: "Infantil / Adaptación",
      color: "#06b6d4",
      description: "Familiarización acuática y seguridad básica",
    },
    {
      code: "principiante",
      name: "Principiante",
      color: "#0ea5e9",
      description: "Flotación, respiración y patada inicial",
    },
    {
      code: "intermedio",
      name: "Intermedio",
      color: "#2563eb",
      description: "Estilos crol, dorso y resistencia moderada",
    },
    {
      code: "avanzado",
      name: "Avanzado",
      color: "#4f46e5",
      description: "Cuatro estilos, virajes y técnica avanzada",
    },
    {
      code: "competitivo",
      name: "Competitivo",
      color: "#0f766e",
      description: "Entrenamiento de rendimiento y velocidad",
    },
  ],
  payment_methods: ["Efectivo", "Transferencia", "Tarjeta", "Otro"],
  cancellation_policy_notes:
    "Las cancelaciones con al menos 12 horas de anticipación no descuentan saldo de clases.",
  updated_at: new Date().toISOString(),
};

export async function getAuthContext(): Promise<AuthContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) return null;

  let instructorId: string | null = null;
  if (profile.role === "instructor") {
    const { data: inst } = await supabase
      .from("instructors")
      .select("id")
      .eq("profile_id", user.id)
      .eq("is_active", true)
      .maybeSingle();
    instructorId = inst?.id ?? null;
  }

  return {
    userId: user.id,
    email: user.email ?? profile.email,
    profile: profile as Profile,
    instructorId,
  };
}

export async function requireActiveStaff(
  allowedRoles?: UserRole[]
): Promise<AuthContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login?error=profile_unavailable");
  }
  if (!ctx.profile.is_active) {
    redirect("/pendiente");
  }
  if (allowedRoles && !allowedRoles.includes(ctx.profile.role)) {
    redirect("/dashboard?acceso=denegado");
  }
  return ctx;
}

export async function verifyActionRole(
  allowedRoles: UserRole[]
): Promise<{ ok: true; ctx: AuthContext } | { ok: false; error: string }> {
  const ctx = await getAuthContext();
  if (!ctx) {
    return { ok: false, error: "Tu sesión expiró. Inicia sesión nuevamente." };
  }
  if (!ctx.profile.is_active) {
    return {
      ok: false,
      error: "Tu cuenta está pendiente de activación por un administrador.",
    };
  }
  if (!allowedRoles.includes(ctx.profile.role)) {
    return {
      ok: false,
      error: "No tienes permisos suficientes para realizar esta acción.",
    };
  }
  return { ok: true, ctx };
}

export async function getAcademySettings(): Promise<AcademySettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("academy_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (!data) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...(data as Partial<AcademySettings>),
    attendance_deduction_rules: {
      ...DEFAULT_SETTINGS.attendance_deduction_rules,
      ...((data.attendance_deduction_rules ??
        {}) as Partial<AcademySettings["attendance_deduction_rules"]>),
    },
    swimming_levels: Array.isArray(data.swimming_levels)
      ? data.swimming_levels
      : DEFAULT_SETTINGS.swimming_levels,
    payment_methods: Array.isArray(data.payment_methods)
      ? data.payment_methods
      : DEFAULT_SETTINGS.payment_methods,
  };
}
