import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  MessageCircle,
  Users,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import {
  addDaysISO,
  formatCurrency,
  formatDate,
  formatMinutes,
  formatTime,
  getLevelInfo,
  todayInTimezoneISO,
} from "@/lib/format";
import { buildWhatsAppHref } from "@/lib/contact";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProcessExpiredButton } from "@/components/dashboard/ProcessExpiredButton";
import { DashboardEasyQuickActions } from "@/components/dashboard/DashboardEasyQuickActions";
import { RememberAcademy } from "@/components/ui/RememberAcademy";
import { APP_NAME } from "@/lib/brand";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ acceso?: string }>;
}) {
  const params = await searchParams;
  const ctx = await requireActiveStaff();
  const settings = await getAcademySettings(ctx.academyId);
  const supabase = await createClient();
  const today = todayInTimezoneISO(settings.timezone);
  const monthStart = `${today.slice(0, 8)}01`;
  const expiringLimit = addDaysISO(today, settings.expiring_soon_days);
  const canSeeFinance = ctx.role !== "instructor";

  const [
    todayClassesRes,
    activeStudentsRes,
    lowBalanceRes,
    expiringPkgsRes,
    monthPaymentsRes,
  ] = await Promise.all([
    supabase
      .from("classes")
      .select(
        `
        id, title, class_date, start_time, end_time, duration_minutes,
        level_code, capacity, lane_or_pool, status, is_demo,
        instructor:instructors(id, full_name),
        enrollments:class_enrollments(id, status),
        attendances(id, status)
      `
      )
      .eq("academy_id", ctx.academyId)
      .eq("class_date", today)
      .neq("status", "cancelled")
      .order("start_time", { ascending: true }),

    supabase
      .from("students")
      .select("id, balance_minutes", { count: "exact" })
      .eq("academy_id", ctx.academyId)
      .eq("status", "active"),

    canSeeFinance
      ? supabase
          .from("students")
          .select(
            "id, full_name, level_code, balance_minutes, phone, is_minor, is_demo, guardians(full_name, phone, is_primary)"
          )
          .eq("academy_id", ctx.academyId)
          .eq("status", "active")
          .lte("balance_minutes", settings.low_balance_threshold_minutes)
          .order("balance_minutes", { ascending: true })
          .limit(8)
      : Promise.resolve({ data: [] }),

    canSeeFinance
      ? supabase
          .from("student_packages")
          .select(
            "id, package_name, remaining_minutes, expires_at, is_demo, student:students(id, full_name)"
          )
          .eq("academy_id", ctx.academyId)
          .eq("status", "active")
          .not("expires_at", "is", null)
          .lte("expires_at", expiringLimit)
          .order("expires_at", { ascending: true })
          .limit(8)
      : Promise.resolve({ data: [] }),

    canSeeFinance
      ? supabase
          .from("payments")
          .select("amount, status")
          .eq("academy_id", ctx.academyId)
          .gte("payment_date", monthStart)
          .eq("status", "paid")
      : Promise.resolve({ data: [] }),
  ]);

  const todayClasses = (todayClassesRes.data ?? []) as Array<{
    id: string;
    title: string;
    class_date: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    level_code: string;
    capacity: number;
    lane_or_pool: string | null;
    status: string;
    is_demo: boolean;
    instructor: { id: string; full_name: string } | { id: string; full_name: string }[] | null;
    enrollments: { id: string; status: string }[];
    attendances: { id: string; status: string }[];
  }>;

  let todayPresent = 0;
  let todayAbsent = 0;
  todayClasses.forEach((c) => {
    (c.attendances ?? []).forEach((a) => {
      if (a.status === "present" || a.status === "late") todayPresent += 1;
      if (a.status === "absent") todayAbsent += 1;
    });
  });

  const activeStudentsCount = activeStudentsRes.count ?? 0;
  const lowBalanceStudents = (lowBalanceRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    level_code: string;
    balance_minutes: number;
    phone: string | null;
    is_minor: boolean;
    is_demo: boolean;
    guardians?: Array<{
      full_name: string;
      phone: string;
      is_primary: boolean;
    }>;
  }>;

  const expiringPackages = (expiringPkgsRes.data ?? []) as Array<{
    id: string;
    package_name: string;
    remaining_minutes: number;
    expires_at: string;
    is_demo: boolean;
    student: { id: string; full_name: string } | { id: string; full_name: string }[] | null;
  }>;

  const monthRevenue = (monthPaymentsRes.data ?? []).reduce(
    (sum, p) => sum + Number(p.amount ?? 0),
    0
  );

  const academyDisplayName = settings.academy_name || ctx.academy.name;

  return (
    <div className="space-y-6">
      <RememberAcademy academyName={academyDisplayName} />
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
            {APP_NAME} · Panel de gestión
          </p>
          <h1 className="text-2xl font-bold text-slate-900">
            ¡Bienvenido a {academyDisplayName}!
          </h1>
          <p className="text-sm text-slate-500">
            Hola, {ctx.profile.full_name || ctx.email} · Resumen de hoy (
            {formatDate(today)}) y del mes en curso.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/asistencia" className="btn-primary">
            Pasar lista hoy
          </Link>
          {canSeeFinance ? (
            <Link href="/clases" className="btn-secondary">
              Programar clase
            </Link>
          ) : null}
        </div>
      </div>

      {params.acceso === "denegado" ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Tu rol actual no tiene acceso a la sección solicitada.
        </div>
      ) : null}

      <DashboardEasyQuickActions
        role={ctx.role}
        todayClassesCount={todayClasses.length}
        lowBalanceCount={lowBalanceStudents.length}
      />

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Clases hoy
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <CalendarClock className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {todayClasses.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {ctx.role === "instructor"
              ? "Sesiones asignadas a ti hoy"
              : "Sesiones activas programadas"}
          </p>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Asistencia de hoy
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="text-3xl font-bold text-emerald-700">
              {todayPresent}
            </span>
            <span className="inline-flex items-center gap-1 text-sm font-semibold text-rose-600">
              <XCircle className="h-4 w-4" />
              {todayAbsent} ausentes
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Presentes / tarde vs ausencias
          </p>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Alumnos activos
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {activeStudentsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {canSeeFinance
              ? `${lowBalanceStudents.length} con alerta de saldo bajo`
              : "Alumnos en tus grupos activos"}
          </p>
        </div>

        {canSeeFinance ? (
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Ingresos del mes
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                <CreditCard className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-900">
              {formatCurrency(monthRevenue, settings.currency)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pagos cobrados desde el {formatDate(monthStart)}
            </p>
          </div>
        ) : (
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Duración estándar
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700">
                <Clock className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-900">
              {formatMinutes(settings.default_class_duration_minutes)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Regla predeterminada por sesión
            </p>
          </div>
        )}
      </div>

      {/* Today's Schedule */}
      <section className="card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Clases programadas para hoy
            </h2>
            <p className="text-xs text-slate-500">
              Accede directamente a cada sesión para pasar lista o revisar cupos.
            </p>
          </div>
          <Link
            href="/clases"
            className="text-sm font-semibold text-sky-700 hover:underline inline-flex items-center gap-1"
          >
            Ver calendario <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {todayClasses.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="Sin clases programadas hoy"
            description="No hay sesiones activas para la fecha de hoy. Puedes crear una clase o generar una recurrencia semanal."
            action={
              canSeeFinance ? (
                <Link href="/clases" className="btn-primary">
                  Ir a Horarios y Clases
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {todayClasses.map((cls) => {
              const instructorObj = Array.isArray(cls.instructor)
                ? cls.instructor[0]
                : cls.instructor;
              const enrolled = (cls.enrollments ?? []).filter(
                (e) => e.status === "enrolled"
              ).length;
              const level = getLevelInfo(settings.swimming_levels, cls.level_code);
              return (
                <div
                  key={cls.id}
                  className="rounded-2xl border border-slate-200 p-4 hover:border-sky-300 transition bg-slate-50/40 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">
                          {cls.title}
                        </span>
                        {cls.is_demo ? <DemoBadge /> : null}
                      </div>
                      <StatusBadge tone="sky">
                        {formatTime(cls.start_time)} - {formatTime(cls.end_time)}
                      </StatusBadge>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold text-white"
                        style={{ backgroundColor: level.color }}
                      >
                        {level.name}
                      </span>
                      <span>
                        Instructor:{" "}
                        <strong>{instructorObj?.full_name ?? "Sin asignar"}</strong>
                      </span>
                      {cls.lane_or_pool ? (
                        <span>· {cls.lane_or_pool}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                    <span className="text-xs font-medium text-slate-600">
                      Cupo: <strong>{enrolled}</strong> / {cls.capacity} ·{" "}
                      {cls.attendances?.length ?? 0} asistencias registradas
                    </span>
                    <Link
                      href={`/asistencia?clase=${cls.id}`}
                      className="text-xs font-semibold text-sky-700 hover:underline inline-flex items-center gap-1"
                    >
                      Pasar lista <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Alerts Grid (Admin & Reception) */}
      {canSeeFinance ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Low Balance Alerts */}
          <section className="card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Alertas de saldo bajo
                  </h2>
                  <p className="text-xs text-slate-500">
                    Alumnos activos con{" "}
                    {formatMinutes(settings.low_balance_threshold_minutes)} o menos
                  </p>
                </div>
              </div>
              <Link
                href="/paquetes"
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                Asignar paquete
              </Link>
            </div>

            {lowBalanceStudents.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Todos los alumnos activos tienen saldo por encima del umbral configurado.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {lowBalanceStudents.map((st) => {
                  const primaryGuardian =
                    st.guardians?.find((g) => g.is_primary) ?? st.guardians?.[0];
                  const contactPhone = st.is_minor
                    ? primaryGuardian?.phone || st.phone
                    : st.phone || primaryGuardian?.phone;
                  const waHref = buildWhatsAppHref(
                    contactPhone,
                    `Hola, te saludamos de ${academyDisplayName}. Te avisamos con cariño que ${st.full_name} tiene ${formatMinutes(st.balance_minutes)} disponibles de clases. Cuando gustes podemos renovar su paquete.`
                  );
                  return (
                    <div
                      key={st.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/alumnos/${st.id}`}
                            className="truncate text-sm font-semibold text-slate-900 hover:text-sky-700"
                          >
                            {st.full_name}
                          </Link>
                          {st.is_demo ? <DemoBadge /> : null}
                        </div>
                        <p className="text-xs text-slate-500">
                          Nivel: {getLevelInfo(settings.swimming_levels, st.level_code).name}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition"
                            title="Enviar aviso por WhatsApp"
                          >
                            <MessageCircle className="h-3.5 w-3.5" /> Avisar
                          </a>
                        ) : null}
                        <StatusBadge tone={st.balance_minutes <= 0 ? "rose" : "amber"}>
                          {formatMinutes(st.balance_minutes)}
                        </StatusBadge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Expiring Packages */}
          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Paquetes próximos a vencer
                </h2>
                <p className="text-xs text-slate-500">
                  Vencen en los próximos {settings.expiring_soon_days} días (o ya vencidos)
                </p>
              </div>
              <ProcessExpiredButton />
            </div>

            {expiringPackages.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No hay paquetes activos próximos a vencer en esta ventana.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {expiringPackages.map((pkg) => {
                  const stObj = Array.isArray(pkg.student)
                    ? pkg.student[0]
                    : pkg.student;
                  const alreadyExpired = pkg.expires_at < today;
                  return (
                    <div
                      key={pkg.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={stObj ? `/alumnos/${stObj.id}` : "/paquetes"}
                            className="truncate text-sm font-semibold text-slate-900 hover:text-sky-700"
                          >
                            {stObj?.full_name ?? "Alumno"}
                          </Link>
                          {pkg.is_demo ? <DemoBadge /> : null}
                        </div>
                        <p className="truncate text-xs text-slate-500">
                          {pkg.package_name} · Restante:{" "}
                          {formatMinutes(pkg.remaining_minutes)}
                        </p>
                      </div>
                      <StatusBadge tone={alreadyExpired ? "rose" : "amber"}>
                        {alreadyExpired ? "Vencido " : "Vence "}
                        {formatDate(pkg.expires_at)}
                      </StatusBadge>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
