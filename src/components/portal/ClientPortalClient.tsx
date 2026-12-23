"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  History,
  Info,
  KeyRound,
  LogOut,
  Package,
  Save,
  User,
  Users,
  Waves,
  X,
} from "lucide-react";
import {
  clientBookClassAction,
  clientCancelBookingAction,
  clientUpdateProfileAction,
} from "@/actions/portal";
import { createClient } from "@/lib/supabase/client";
import {
  ATTENDANCE_STATUS_LABELS,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatMinutesSigned,
  formatTime,
  getLevelInfo,
  MOVEMENT_TYPE_LABELS,
} from "@/lib/format";
import type {
  Academy,
  AcademySettings,
  AttendanceRecord,
  BalanceMovement,
  ClassEnrollment,
  ClientAvailableClass,
  ClientStudentLink,
  Profile,
  Student,
  StudentPackage,
} from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { PwaInstallButton } from "@/components/pwa/PwaInstallButton";
import { RememberAcademy } from "@/components/ui/RememberAcademy";
import {
  useViewMode,
  ViewModeToggle,
} from "@/components/ui/ViewModeProvider";
import { APP_NAME } from "@/lib/brand";

type PortalTab = "reservas" | "historial" | "perfil";

export function ClientPortalClient({
  profile,
  links,
  activeLink,
  settings,
  availableClasses,
  packages,
  enrollments,
  attendances,
  movements,
  hasStaffAccess,
  isSuperadmin,
}: {
  profile: Profile;
  links: (ClientStudentLink & { academy: Academy; student: Student })[];
  activeLink: ClientStudentLink & { academy: Academy; student: Student };
  settings: AcademySettings;
  availableClasses: ClientAvailableClass[];
  packages: StudentPackage[];
  enrollments: ClassEnrollment[];
  attendances: AttendanceRecord[];
  movements: BalanceMovement[];
  hasStaffAccess: boolean;
  isSuperadmin: boolean;
}) {
  const router = useRouter();
  const { easyMode } = useViewMode();
  const student = activeLink.student;
  const academy = activeLink.academy;
  const academyDisplayName = settings.academy_name || academy.name;

  const [tab, setTab] = useState<PortalTab>("reservas");
  const [dateFilter, setDateFilter] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Booking / Cancel confirmation modals
  const [confirmBook, setConfirmBook] = useState<ClientAvailableClass | null>(
    null
  );
  const [confirmCancel, setConfirmCancel] =
    useState<ClientAvailableClass | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  // Profile edit form
  const [phone, setPhone] = useState(student.phone ?? "");
  const [email, setEmail] = useState(student.email ?? "");
  const [emergencyContact, setEmergencyContact] = useState(
    student.emergency_contact ?? ""
  );
  const [medicalNotes, setMedicalNotes] = useState(student.medical_notes ?? "");
  const [profileSaving, setProfileSaving] = useState(false);

  // Compute package visual stats (used vs available)
  const activePackages = useMemo(
    () => packages.filter((p) => p.status === "active"),
    [packages]
  );
  const primaryPackage = activePackages[0] ?? packages[0] ?? null;

  const totalPlanMinutes = useMemo(() => {
    if (activePackages.length > 0) {
      return activePackages.reduce((sum, p) => sum + p.total_minutes, 0);
    }
    if (primaryPackage) return primaryPackage.total_minutes;
    return Math.max(student.balance_minutes, 0);
  }, [activePackages, primaryPackage, student.balance_minutes]);

  const availableMinutes = Math.max(0, student.balance_minutes);
  const usedMinutes = Math.max(0, totalPlanMinutes - availableMinutes);
  const availablePct =
    totalPlanMinutes > 0
      ? Math.min(100, Math.round((availableMinutes / totalPlanMinutes) * 100))
      : 0;
  const usedPct = Math.max(0, 100 - availablePct);

  const levelInfo = getLevelInfo(settings.swimming_levels, student.level_code);

  const filteredClasses = useMemo(() => {
    if (!dateFilter) return availableClasses;
    return availableClasses.filter((c) => c.class_date === dateFilter);
  }, [availableClasses, dateFilter]);

  const lateCancelPolicyText =
    settings.late_cancellation_action === "consume_credit"
      ? "consume el crédito de la clase"
      : "conserva el crédito sin penalización";
  const noShowPolicyText =
    settings.no_show_action === "consume_credit"
      ? "consume el crédito de la clase"
      : "conserva el crédito";

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleBookConfirm() {
    if (!confirmBook) return;
    setActionBusy(true);
    setFeedback(null);
    const res = await clientBookClassAction(confirmBook.id, student.id);
    setActionBusy(false);
    setConfirmBook(null);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Reserva confirmada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo reservar." });
    }
  }

  async function handleCancelConfirm() {
    if (!confirmCancel) return;
    setActionBusy(true);
    setFeedback(null);
    const res = await clientCancelBookingAction(
      confirmCancel.id,
      student.id,
      cancelReason
    );
    setActionBusy(false);
    setConfirmCancel(null);
    setCancelReason("");
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Reserva cancelada." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo cancelar." });
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSaving(true);
    setFeedback(null);
    const res = await clientUpdateProfileAction({
      student_id: student.id,
      phone,
      email,
      emergency_contact: emergencyContact,
      medical_notes: medicalNotes,
    });
    setProfileSaving(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Perfil guardado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al guardar." });
    }
  }

  // SVG Donut ring geometry
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const availStroke = (availablePct / 100) * circumference;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <RememberAcademy academyName={academyDisplayName} />
      {/* Top Client Portal Header */}
      <header className="bg-[#0c2d48] text-white sticky top-0 z-30 border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
              <Waves className="h-5 w-5" />
            </div>
            <div>
              <p className="font-bold text-base leading-tight">
                {academyDisplayName}
              </p>
              <p className="text-xs text-sky-200/80">
                {APP_NAME} · Portal de Clientes ·{" "}
                {profile.full_name || profile.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ViewModeToggle variant="header-dark" />
            <PwaInstallButton variant="header-dark" label="Instalar app" />
            {hasStaffAccess ? (
              <Link
                href="/dashboard"
                className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                Panel Personal
              </Link>
            ) : null}
            {isSuperadmin ? (
              <Link
                href="/superadmin"
                className="rounded-xl bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/30"
              >
                Superadmin
              </Link>
            ) : null}
            <Link
              href="/cambiar-contrasena"
              className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 inline-flex items-center gap-1"
            >
              <KeyRound className="h-3.5 w-3.5" /> Clave
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              {signingOut ? "..." : "Salir"}
            </button>
          </div>
        </div>
      </header>

      <main
        className={`flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 ${
          easyMode ? "pb-28 md:pb-8" : ""
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              {APP_NAME} · Portal de Clientes
            </p>
            <h1 className="text-2xl font-bold text-slate-900">
              ¡Bienvenido a {academyDisplayName}!
            </h1>
            <p className="text-sm text-slate-500">
              Hola, {student.full_name}. Consulta tu saldo de clases, calendario
              y reservas.
            </p>
          </div>
        </div>

        <PwaInstallButton variant="banner" label="Instalar app" />

        {/* Multi-Student Switcher for Parents/Guardians */}
        {links.length > 1 ? (
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <Users className="h-4 w-4 text-sky-600" />
              Perfiles de alumnos asociados a tu cuenta:
            </div>
            <div className="flex flex-wrap gap-2">
              {links.map((l) => {
                const selected = l.student_id === student.id;
                return (
                  <Link
                    key={l.id}
                    href={`/portal?alumno=${l.student_id}`}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? "bg-sky-600 text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {l.student.full_name}{" "}
                    <span className="opacity-75">({l.relationship})</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Hero Balance & Visual Chart Card */}
        <section className="card overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left: Visual Donut + Label */}
            <div className="lg:col-span-5 bg-gradient-to-br from-[#0c2d48] via-[#0e4268] to-sky-700 text-white p-5 sm:p-6 flex flex-col sm:flex-row items-center text-center sm:text-left gap-4 sm:gap-5">
              <div className="relative h-28 w-28 shrink-0">
                <svg
                  viewBox="0 0 100 100"
                  className="h-full w-full -rotate-90"
                  aria-label="Gráfico de saldo disponible vs usado"
                >
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="10"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={`${availStroke} ${circumference}`}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xl font-bold">{availablePct}%</span>
                  <span className="text-[10px] uppercase tracking-wider text-sky-200">
                    disponible
                  </span>
                </div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-100">
                  {student.full_name} · {levelInfo.name}
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold leading-tight">
                  {formatMinutes(student.balance_minutes)}
                </h1>
                <p className="text-xs sm:text-sm text-sky-100">
                  {totalPlanMinutes > 0
                    ? `${formatMinutes(availableMinutes)} disponibles de ${formatMinutes(totalPlanMinutes)}`
                    : "Sin paquete activo asignado"}
                </p>
              </div>
            </div>

            {/* Right: Progress Bar Breakdown + Active Package Info */}
            <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4 bg-white">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-sky-600" />
                    <h2 className="text-sm font-bold text-slate-900">
                      {activePackages.length > 0
                        ? activePackages.map((p) => p.package_name).join(" + ")
                        : primaryPackage
                          ? `Último paquete: ${primaryPackage.package_name}`
                          : "Sin paquete activo"}
                    </h2>
                  </div>
                  {primaryPackage?.expires_at ? (
                    <StatusBadge tone="sky">
                      Vence: {formatDate(primaryPackage.expires_at)}
                    </StatusBadge>
                  ) : null}
                </div>

                {/* Comparative Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-sky-700">
                      Disponible: {formatMinutes(availableMinutes)} ({availablePct}%)
                    </span>
                    <span className="text-slate-500">
                      Usado: {formatMinutes(usedMinutes)} ({usedPct}%)
                    </span>
                  </div>
                  <div className="h-3.5 w-full rounded-full bg-slate-200 overflow-hidden flex">
                    <div
                      className="h-full bg-sky-600 transition-all"
                      style={{ width: `${availablePct}%` }}
                    />
                    <div
                      className="h-full bg-slate-400/70 transition-all"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Cancellation Policy Strip */}
              <div className="rounded-xl bg-sky-50/70 border border-sky-200 px-4 py-3 text-xs text-sky-950 flex items-start gap-2.5">
                <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Regla de cancelación ({settings.timezone}):
                  </p>
                  <p className="mt-0.5 text-sky-900/90">
                    Cancela sin costo hasta{" "}
                    <strong>{settings.cancellation_notice_hours} horas</strong>{" "}
                    antes de la clase. Cancelar fuera de plazo{" "}
                    <strong>{lateCancelPolicyText}</strong>; inasistencia{" "}
                    <strong>{noShowPolicyText}</strong>.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {feedback ? (
          <ToastBanner
            type={feedback.type}
            message={feedback.text}
            onDismiss={() => setFeedback(null)}
          />
        ) : null}

        {/* Portal Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: "reservas", label: "Calendario y Reservas", icon: CalendarDays },
            { id: "historial", label: "Historial y Movimientos", icon: History },
            { id: "perfil", label: "Mi Perfil", icon: User },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as PortalTab)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                  tab === t.id
                    ? "bg-sky-600 text-white shadow-xs"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: CALENDAR & BOOKINGS */}
        {tab === "reservas" ? (
          <div className="space-y-4">
            <div className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Clases disponibles (próximos 60 días)
                </h2>
                <p className="text-xs text-slate-500">
                  {settings.enforce_level_compatibility
                    ? `Solo puedes reservar clases compatibles con tu nivel (${levelInfo.name}).`
                    : "Elige una clase disponible para reservar o apuntarte a lista de espera."}
                </p>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="input-field py-2 text-xs w-full sm:w-44"
                  aria-label="Filtrar por fecha"
                />
                {dateFilter ? (
                  <button
                    type="button"
                    onClick={() => setDateFilter("")}
                    className="btn-secondary text-xs py-2 px-3"
                  >
                    Ver todas
                  </button>
                ) : null}
              </div>
            </div>

            {filteredClasses.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="No hay clases disponibles en esta fecha"
                description="Prueba seleccionando otra fecha o consulta con la academia sobre próximos horarios."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredClasses.map((cls) => {
                  const clsLevel = getLevelInfo(
                    settings.swimming_levels,
                    cls.level_code
                  );
                  const spotsLeft = Math.max(0, cls.capacity - cls.enrolled_count);
                  const isFull = spotsLeft === 0;
                  const incompatibleLevel =
                    settings.enforce_level_compatibility &&
                    cls.level_code !== student.level_code;
                  const isBooked = cls.my_status === "enrolled";
                  const isWaitlisted = cls.my_status === "waitlisted";

                  return (
                    <div
                      key={cls.id}
                      className={`card p-5 flex flex-col justify-between gap-4 transition ${
                        isBooked
                          ? "border-emerald-300 bg-emerald-50/30"
                          : isWaitlisted
                            ? "border-amber-300 bg-amber-50/30"
                            : ""
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-slate-900">
                              {cls.title}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {formatDate(cls.class_date)} ·{" "}
                              <strong>
                                {formatTime(cls.start_time)} -{" "}
                                {formatTime(cls.end_time)}
                              </strong>{" "}
                              ({cls.duration_minutes} min)
                            </p>
                          </div>
                          {isBooked ? (
                            <StatusBadge tone="emerald">
                              <CheckCircle2 className="h-3 w-3" /> Reservada
                            </StatusBadge>
                          ) : isWaitlisted ? (
                            <StatusBadge tone="amber">
                              Espera #{cls.my_waitlist_position}
                            </StatusBadge>
                          ) : isFull ? (
                            <StatusBadge tone="rose">Llena</StatusBadge>
                          ) : (
                            <StatusBadge tone="sky">
                              {spotsLeft} cupo(s)
                            </StatusBadge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span
                            className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: clsLevel.color }}
                          >
                            {clsLevel.name}
                          </span>
                          <span>
                            Instructor:{" "}
                            <strong>{cls.instructor_name ?? "Por asignar"}</strong>
                          </span>
                          {cls.lane_or_pool ? (
                            <span>· {cls.lane_or_pool}</span>
                          ) : null}
                        </div>

                        {incompatibleLevel ? (
                          <p className="text-[11px] text-amber-800 flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            Requiere nivel {clsLevel.name} (tu perfil es{" "}
                            {levelInfo.name}).
                          </p>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                        <span className="text-xs text-slate-500">
                          Ocupación: {cls.enrolled_count}/{cls.capacity}
                          {cls.waitlist_count > 0
                            ? ` · ${cls.waitlist_count} en espera`
                            : ""}
                        </span>

                        {isBooked || isWaitlisted ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelReason("");
                              setConfirmCancel(cls);
                            }}
                            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            {isWaitlisted
                              ? "Salir de espera"
                              : "Cancelar reserva"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              incompatibleLevel ||
                              (isFull && !settings.enable_waitlist)
                            }
                            onClick={() => setConfirmBook(cls)}
                            className="btn-primary text-xs py-1.5 px-3.5"
                          >
                            {isFull
                              ? settings.enable_waitlist
                                ? "Apuntarme a lista de espera"
                                : "Sin cupo"
                              : "Reservar clase"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 2: HISTORY & BALANCE MOVEMENTS */}
        {tab === "historial" ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Bookings & Attendances */}
            <div className="space-y-6">
              <section className="card p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900">
                  Historial de reservas y cancelaciones
                </h2>
                {enrollments.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Todavía no tienes reservas registradas.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                    {enrollments.map((e) => (
                      <div
                        key={e.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {e.class?.title ?? "Clase"}
                          </p>
                          <p className="text-slate-500">
                            {formatDate(e.class?.class_date)} ·{" "}
                            {formatTime(e.class?.start_time)}
                            {e.penalty_minutes && e.penalty_minutes > 0
                              ? ` · Penalización: ${formatMinutes(e.penalty_minutes)}`
                              : ""}
                          </p>
                        </div>
                        <StatusBadge
                          tone={
                            e.status === "enrolled"
                              ? "emerald"
                              : e.status === "waitlisted"
                                ? "amber"
                                : e.status === "cancelled_late"
                                  ? "rose"
                                  : "neutral"
                          }
                        >
                          {e.status === "enrolled"
                            ? "Confirmada"
                            : e.status === "waitlisted"
                              ? `Espera #${e.waitlist_position ?? ""}`
                              : e.status === "cancelled_late"
                                ? "Cancelada tardía"
                                : "Cancelada"}
                        </StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="card p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900">
                  Asistencias procesadas
                </h2>
                {attendances.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Sin asistencias registradas todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                    {attendances.map((a) => (
                      <div
                        key={a.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {a.class?.title ?? "Clase"}
                          </p>
                          <p className="text-slate-500">
                            {formatDate(a.class?.class_date)} · Consumido:{" "}
                            <strong>{formatMinutes(a.charged_minutes)}</strong>
                          </p>
                        </div>
                        <StatusBadge
                          tone={
                            a.status === "present"
                              ? "emerald"
                              : a.status === "late"
                                ? "amber"
                                : a.status === "absent"
                                  ? "rose"
                                  : "neutral"
                          }
                        >
                          {ATTENDANCE_STATUS_LABELS[a.status]}
                        </StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Immutable Balance Ledger */}
            <section className="card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-sky-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Movimientos de saldo ({movements.length})
                </h2>
              </div>
              {movements.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No hay movimientos registrados en tu saldo.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[660px] overflow-y-auto pr-1">
                  {movements.map((m) => (
                    <div key={m.id} className="py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge
                          tone={
                            m.delta_minutes > 0
                              ? "emerald"
                              : m.movement_type === "expiration"
                                ? "rose"
                                : "sky"
                          }
                        >
                          {MOVEMENT_TYPE_LABELS[m.movement_type]}
                        </StatusBadge>
                        <span
                          className={`font-bold text-sm ${
                            m.delta_minutes > 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {formatMinutesSigned(m.delta_minutes)}
                        </span>
                      </div>
                      <p className="text-slate-700">{m.reason}</p>
                      <p className="text-slate-400">
                        {formatDateTime(m.created_at)} · Saldo posterior:{" "}
                        <strong>{formatMinutes(m.balance_after_minutes)}</strong>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* TAB 3: MY PROFILE */}
        {tab === "perfil" ? (
          <form onSubmit={handleSaveProfile} className="card p-6 max-w-2xl space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Datos del perfil — {student.full_name}
              </h2>
              <p className="text-xs text-slate-500">
                Nivel asignado por la academia: <strong>{levelInfo.name}</strong> ·
                Inscrito desde {formatDate(student.enrolled_at)}.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-field">Teléfono</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-field">Correo de contacto</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-field">Contacto de emergencia</label>
                <input
                  type="text"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Nombre y teléfono"
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-field">Notas médicas / alergias</label>
                <textarea
                  rows={3}
                  value={medicalNotes}
                  onChange={(e) => setMedicalNotes(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileSaving}
                className="btn-primary"
              >
                <Save className="h-4 w-4" />
                {profileSaving ? "Guardando..." : "Guardar datos de contacto"}
              </button>
            </div>
          </form>
        ) : null}
      </main>

      {/* MODAL: Confirm Booking (shows cancellation rule explicitly before confirming) */}
      {confirmBook ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {confirmBook.enrolled_count >= confirmBook.capacity
                  ? "Confirmar lista de espera"
                  : "Confirmar reserva de clase"}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmBook(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900 text-sm">
                {confirmBook.title}
              </p>
              <p className="text-slate-600">
                Alumno: <strong>{student.full_name}</strong>
              </p>
              <p className="text-slate-600">
                Fecha: <strong>{formatDate(confirmBook.class_date)}</strong> ·{" "}
                {formatTime(confirmBook.start_time)} -{" "}
                {formatTime(confirmBook.end_time)} ({confirmBook.duration_minutes}{" "}
                min)
              </p>
            </div>

            <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 space-y-1">
              <p className="font-bold">Política de cancelación de la academia:</p>
              <p>
                Puedes cancelar sin penalización hasta{" "}
                <strong>{settings.cancellation_notice_hours} horas antes</strong>{" "}
                (límite: {formatDateTime(confirmBook.cancel_deadline)}). Si
                cancelas después del plazo, la regla configurada{" "}
                <strong>{lateCancelPolicyText}</strong>.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmBook(null)}
                disabled={actionBusy}
                className="btn-secondary"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={handleBookConfirm}
                disabled={actionBusy}
                className="btn-primary"
              >
                {actionBusy ? "Confirmando..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* MODAL: Confirm Cancellation */}
      {confirmCancel ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Cancelar reserva — {confirmCancel.title}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmCancel(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {confirmCancel.my_status === "waitlisted" ? (
              <p className="text-xs text-slate-600">
                Salir de la lista de espera no afecta tu saldo.
              </p>
            ) : confirmCancel.can_cancel_on_time ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900">
                <strong>Dentro del plazo permitido:</strong> tu cancelación no
                tendrá penalización y conservarás tu saldo intacto.
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
                <strong>Fuera del plazo de {settings.cancellation_notice_hours} horas:</strong>{" "}
                de acuerdo con la configuración de la academia, esta cancelación{" "}
                <strong>{lateCancelPolicyText}</strong>.
              </div>
            )}

            <div>
              <label className="label-field">Motivo (opcional)</label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ej. Contratiempo personal"
                className="input-field"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(null)}
                disabled={actionBusy}
                className="btn-secondary"
              >
                Mantener reserva
              </button>
              <button
                type="button"
                onClick={handleCancelConfirm}
                disabled={actionBusy}
                className="btn-danger"
              >
                {actionBusy ? "Cancelando..." : "Sí, cancelar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {easyMode ? (
        <nav
          aria-label="Navegación rápida del Portal"
          className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-white border-t-2 border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-3 gap-1.5 px-2 py-1.5">
            {(
              [
                { id: "reservas" as PortalTab, label: "Clases", icon: CalendarDays },
                { id: "historial" as PortalTab, label: "Historial", icon: History },
                { id: "perfil" as PortalTab, label: "Mi Perfil", icon: User },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 min-h-[60px] text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
