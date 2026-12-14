import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type {
  Academy,
  AcademyMembership,
  AcademySettings,
  ClientStudentLink,
  Profile,
  Student,
  UserRole,
} from "./types";

export interface PlatformAuthContext {
  userId: string;
  email: string;
  profile: Profile;
  sessionRevoked: boolean;
  memberships: (AcademyMembership & { academy: Academy })[];
  activeMembership: (AcademyMembership & { academy: Academy }) | null;
  clientLinks: (ClientStudentLink & { academy: Academy; student: Student })[];
  suspendedAcademy: Academy | null;
}

export interface ClientPortalContext {
  userId: string;
  email: string;
  profile: Profile;
  links: (ClientStudentLink & { academy: Academy; student: Student })[];
  hasStaffAccess: boolean;
  isSuperadmin: boolean;
}

export interface AcademyStaffContext {
  userId: string;
  email: string;
  profile: Profile;
  academy: Academy;
  academyId: string;
  role: UserRole;
  membership: AcademyMembership & { academy: Academy };
  memberships: (AcademyMembership & { academy: Academy })[];
  instructorId: string | null;
}

export const DEFAULT_SETTINGS: Omit<AcademySettings, "academy_id"> = {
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
  cancellation_notice_hours: 24,
  allow_negative_balance: false,
  enforce_level_compatibility: false,
  enable_waitlist: true,
  late_cancellation_action: "consume_credit",
  no_show_action: "consume_credit",
  attendance_time_mode: "scheduled_duration",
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
    "Las cancelaciones con al menos 24 horas de anticipación no descuentan saldo de clases.",
  updated_at: new Date().toISOString(),
};

function decodeJwtIat(token: string | undefined): number | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as { iat?: number };
    return typeof payload.iat === "number" ? payload.iat * 1000 : null;
  } catch {
    return null;
  }
}

export async function getPlatformAuthContext(): Promise<PlatformAuthContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [{ data: profileData }, { data: sessionData }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.auth.getSession(),
  ]);

  if (!profileData) return null;
  const profile = profileData as Profile;

  // Check explicit session revocation timestamp against JWT issued-at / last_sign_in_at
  let sessionRevoked = false;
  if (profile.session_revoked_at) {
    const revokedMs = new Date(profile.session_revoked_at).getTime();
    const tokenIatMs = decodeJwtIat(sessionData.session?.access_token);
    const lastSignInMs = user.last_sign_in_at
      ? new Date(user.last_sign_in_at).getTime()
      : null;
    const referenceMs = Math.max(tokenIatMs ?? 0, lastSignInMs ?? 0);
    if (referenceMs > 0 && referenceMs + 2000 < revokedMs) {
      sessionRevoked = true;
    }
  }

  const [{ data: membershipsData }, { data: clientLinksData }] =
    await Promise.all([
      supabase
        .from("academy_memberships")
        .select("*, academy:academies(*)")
        .eq("profile_id", user.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("client_student_links")
        .select("*, academy:academies(*), student:students(*)")
        .eq("profile_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: true }),
    ]);

  const allMemberships = (
    (membershipsData ?? []) as Array<
      AcademyMembership & { academy: Academy | Academy[] | null }
    >
  )
    .map((m) => ({
      ...m,
      academy: Array.isArray(m.academy) ? m.academy[0] : m.academy,
    }))
    .filter((m): m is AcademyMembership & { academy: Academy } =>
      Boolean(m.academy)
    );

  const allClientLinks = (
    (clientLinksData ?? []) as Array<
      ClientStudentLink & {
        academy: Academy | Academy[] | null;
        student: Student | Student[] | null;
      }
    >
  )
    .map((l) => ({
      ...l,
      academy: Array.isArray(l.academy) ? l.academy[0] : l.academy,
      student: Array.isArray(l.student) ? l.student[0] : l.student,
    }))
    .filter(
      (l): l is ClientStudentLink & { academy: Academy; student: Student } =>
        Boolean(l.academy && l.student)
    );

  const activeClientLinks = allClientLinks.filter(
    (l) => l.academy.status === "active"
  );

  const activeMemberships = allMemberships.filter(
    (m) => m.status === "active" && m.academy.status === "active"
  );

  const activeMembership =
    activeMemberships.find(
      (m) => m.academy_id === profile.active_academy_id
    ) ??
    activeMemberships[0] ??
    null;

  const suspendedMembership = allMemberships.find(
    (m) =>
      m.status === "active" &&
      (m.academy.status === "suspended" || m.academy.status === "archived")
  );
  const suspendedClientLink = allClientLinks.find(
    (l) => l.academy.status === "suspended" || l.academy.status === "archived"
  );

  return {
    userId: user.id,
    email: user.email ?? profile.email,
    profile,
    sessionRevoked,
    memberships: activeMemberships,
    activeMembership,
    clientLinks: activeClientLinks,
    suspendedAcademy:
      suspendedMembership?.academy ?? suspendedClientLink?.academy ?? null,
  };
}

export async function requireSuperadmin(): Promise<PlatformAuthContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const ctx = await getPlatformAuthContext();
  if (!ctx) redirect("/login?error=profile_unavailable");

  if (ctx.sessionRevoked) {
    redirect("/login?error=session_revoked");
  }
  if (ctx.profile.platform_status === "suspended") {
    redirect("/acceso-suspendido");
  }
  if (ctx.profile.must_change_password) {
    redirect("/cambiar-contrasena");
  }
  if (!ctx.profile.is_superadmin) {
    redirect("/dashboard?acceso=denegado");
  }
  return ctx;
}

export async function verifySuperadminAction(): Promise<
  { ok: true; ctx: PlatformAuthContext } | { ok: false; error: string }
> {
  const ctx = await getPlatformAuthContext();
  if (!ctx) return { ok: false, error: "Tu sesión expiró. Inicia sesión nuevamente." };
  if (ctx.sessionRevoked) {
    return {
      ok: false,
      error: "Tu sesión fue revocada. Inicia sesión nuevamente.",
    };
  }
  if (ctx.profile.platform_status === "suspended") {
    return { ok: false, error: "Tu cuenta está suspendida." };
  }
  if (ctx.profile.must_change_password) {
    return { ok: false, error: "Debes cambiar tu contraseña antes de continuar." };
  }
  if (!ctx.profile.is_superadmin) {
    return {
      ok: false,
      error: "Acceso restringido únicamente al superadministrador global.",
    };
  }
  return { ok: true, ctx };
}

export async function requireActiveStaff(
  allowedRoles?: UserRole[]
): Promise<AcademyStaffContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const pctx = await getPlatformAuthContext();
  if (!pctx) redirect("/login?error=profile_unavailable");

  if (pctx.sessionRevoked) {
    redirect("/login?error=session_revoked");
  }
  if (pctx.profile.platform_status === "suspended") {
    redirect("/acceso-suspendido");
  }
  if (pctx.profile.must_change_password) {
    redirect("/cambiar-contrasena");
  }

  if (!pctx.activeMembership) {
    if (pctx.profile.is_superadmin) {
      redirect("/superadmin");
    }
    if (pctx.clientLinks.length > 0) {
      redirect("/portal");
    }
    if (pctx.suspendedAcademy) {
      redirect("/academia-suspendida");
    }
    redirect("/pendiente");
  }

  const active = pctx.activeMembership;
  if (allowedRoles && !allowedRoles.includes(active.role)) {
    redirect("/dashboard?acceso=denegado");
  }

  let instructorId: string | null = null;
  if (active.role === "instructor") {
    const { data: inst } = await supabase
      .from("instructors")
      .select("id")
      .eq("academy_id", active.academy_id)
      .eq("profile_id", pctx.userId)
      .eq("is_active", true)
      .maybeSingle();
    instructorId = inst?.id ?? null;
  }

  return {
    userId: pctx.userId,
    email: pctx.email,
    profile: pctx.profile,
    academy: active.academy,
    academyId: active.academy_id,
    role: active.role,
    membership: active,
    memberships: pctx.memberships,
    instructorId,
  };
}

export async function verifyActionRole(
  allowedRoles: UserRole[]
): Promise<
  { ok: true; ctx: AcademyStaffContext } | { ok: false; error: string }
> {
  const pctx = await getPlatformAuthContext();
  if (!pctx) {
    return { ok: false, error: "Tu sesión expiró. Inicia sesión nuevamente." };
  }
  if (pctx.sessionRevoked) {
    return {
      ok: false,
      error: "Tu sesión fue revocada por un administrador. Inicia sesión de nuevo.",
    };
  }
  if (pctx.profile.platform_status === "suspended") {
    return { ok: false, error: "Tu cuenta está suspendida a nivel de plataforma." };
  }
  if (pctx.profile.must_change_password) {
    return { ok: false, error: "Debes cambiar tu contraseña antes de continuar." };
  }
  if (!pctx.activeMembership) {
    return {
      ok: false,
      error: pctx.suspendedAcademy
        ? "Tu academia se encuentra suspendida temporalmente."
        : "No tienes acceso activo a ninguna academia.",
    };
  }

  const active = pctx.activeMembership;
  if (!allowedRoles.includes(active.role)) {
    return {
      ok: false,
      error: "No tienes permisos suficientes en esta academia para realizar esta acción.",
    };
  }

  return {
    ok: true,
    ctx: {
      userId: pctx.userId,
      email: pctx.email,
      profile: pctx.profile,
      academy: active.academy,
      academyId: active.academy_id,
      role: active.role,
      membership: active,
      memberships: pctx.memberships,
      instructorId: null,
    },
  };
}

export async function requireClientPortal(): Promise<ClientPortalContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const pctx = await getPlatformAuthContext();
  if (!pctx) redirect("/login?error=profile_unavailable");
  if (pctx.sessionRevoked) redirect("/login?error=session_revoked");
  if (pctx.profile.platform_status === "suspended") redirect("/acceso-suspendido");
  if (pctx.profile.must_change_password) redirect("/cambiar-contrasena");

  if (pctx.clientLinks.length === 0) {
    if (pctx.suspendedAcademy) redirect("/academia-suspendida");
    if (pctx.activeMembership) redirect("/dashboard");
    if (pctx.profile.is_superadmin) redirect("/superadmin");
    redirect("/pendiente");
  }

  return {
    userId: pctx.userId,
    email: pctx.email,
    profile: pctx.profile,
    links: pctx.clientLinks,
    hasStaffAccess: Boolean(pctx.activeMembership),
    isSuperadmin: pctx.profile.is_superadmin,
  };
}

export async function getAcademySettings(
  academyId: string
): Promise<AcademySettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("academy_settings")
    .select("*")
    .eq("academy_id", academyId)
    .maybeSingle();

  if (!data) {
    return { ...DEFAULT_SETTINGS, academy_id: academyId };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(data as Partial<AcademySettings>),
    academy_id: academyId,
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
