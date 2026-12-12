import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  CreditCard,
  History,
  Package,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getAcademySettings, requireActiveStaff } from "@/lib/auth";
import {
  ATTENDANCE_STATUS_LABELS,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatMinutesSigned,
  getLevelInfo,
  MOVEMENT_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  STUDENT_STATUS_LABELS,
} from "@/lib/format";
import type {
  AttendanceRecord,
  BalanceMovement,
  PaymentRecord,
  Student,
  StudentPackage,
} from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";

export const dynamic = "force-dynamic";

export default async function StudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireActiveStaff();
  const [settings, supabase] = await Promise.all([
    getAcademySettings(ctx.academyId),
    createClient(),
  ]);
  const canSeeFinance = ctx.role !== "instructor";

  const { data: studentData } = await supabase
    .from("students")
    .select("*, guardians(*)")
    .eq("id", id)
    .eq("academy_id", ctx.academyId)
    .maybeSingle();

  if (!studentData) {
    notFound();
  }
  const student = studentData as Student;
  const level = getLevelInfo(settings.swimming_levels, student.level_code);

  const [packagesRes, movementsRes, attendancesRes, paymentsRes] =
    await Promise.all([
      canSeeFinance
        ? supabase
            .from("student_packages")
            .select("*")
            .eq("student_id", id)
            .order("assigned_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      canSeeFinance
        ? supabase
            .from("balance_movements")
            .select("*, recorder:profiles(id, full_name, email)")
            .eq("student_id", id)
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [] }),
      supabase
        .from("attendances")
        .select("*, class:classes(id, title, class_date, start_time, end_time)")
        .eq("student_id", id)
        .order("recorded_at", { ascending: false })
        .limit(30),
      canSeeFinance
        ? supabase
            .from("payments")
            .select("*, student_package:student_packages(id, package_name)")
            .eq("student_id", id)
            .order("payment_date", { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] }),
    ]);

  const studentPackages = (packagesRes.data ?? []) as StudentPackage[];
  const movements = (movementsRes.data ?? []) as BalanceMovement[];
  const attendances = (attendancesRes.data ?? []) as AttendanceRecord[];
  const payments = (paymentsRes.data ?? []) as PaymentRecord[];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/alumnos"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            aria-label="Volver a alumnos"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900">
                {student.full_name}
              </h1>
              {student.is_minor ? (
                <StatusBadge tone="purple">Menor de edad</StatusBadge>
              ) : null}
              {student.is_demo ? <DemoBadge /> : null}
              <StatusBadge
                tone={
                  student.status === "active"
                    ? "emerald"
                    : student.status === "paused"
                      ? "amber"
                      : "neutral"
                }
              >
                {STUDENT_STATUS_LABELS[student.status]}
              </StatusBadge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Inscrito desde el {formatDate(student.enrolled_at)} · Nivel{" "}
              <strong>{level.name}</strong>
            </p>
          </div>
        </div>
        {canSeeFinance ? (
          <Link href={`/paquetes?alumno=${student.id}`} className="btn-primary">
            Asignar paquete / Ajustar saldo
          </Link>
        ) : null}
      </div>

      {/* Top Info Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="card p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Datos del alumno
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Fecha nac.:</dt>
              <dd className="font-medium text-slate-900">
                {formatDate(student.birth_date)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Teléfono:</dt>
              <dd className="font-medium text-slate-900">
                {student.phone || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Correo:</dt>
              <dd className="font-medium text-slate-900">
                {student.email || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Emergencia:</dt>
              <dd className="font-medium text-slate-900">
                {student.emergency_contact || "—"}
              </dd>
            </div>
          </dl>
          {student.medical_notes ? (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 flex gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Notas médicas</p>
                <p>{student.medical_notes}</p>
              </div>
            </div>
          ) : null}
          {student.notes ? (
            <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">
              {student.notes}
            </p>
          ) : null}
        </div>

        <div className="card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-sky-700" />
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
              Responsables / Tutores
            </h2>
          </div>
          {!student.guardians || student.guardians.length === 0 ? (
            <p className="text-sm text-slate-500">
              Sin responsables registrados.
            </p>
          ) : (
            <div className="space-y-3">
              {student.guardians.map((g) => (
                <div
                  key={g.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm"
                >
                  <p className="font-semibold text-slate-900">
                    {g.full_name}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({g.relationship})
                    </span>
                  </p>
                  <p className="text-xs text-slate-600 mt-1">Tel: {g.phone}</p>
                  {g.email ? (
                    <p className="text-xs text-slate-600">Correo: {g.email}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 flex flex-col justify-between bg-gradient-to-br from-[#0c2d48] to-sky-800 text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-200">
              Saldo actual disponible
            </p>
            <p className="mt-3 text-4xl font-bold">
              {formatMinutes(student.balance_minutes)}
            </p>
            <p className="mt-1 text-xs text-sky-100/80">
              Equivalente a {student.balance_minutes} minutos disponibles
            </p>
          </div>
          <div className="mt-6 pt-4 border-t border-white/15 flex items-center justify-between text-xs text-sky-100">
            <span>Umbral alerta: {formatMinutes(settings.low_balance_threshold_minutes)}</span>
            {student.balance_minutes <= settings.low_balance_threshold_minutes ? (
              <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 font-semibold text-amber-200">
                Saldo bajo
              </span>
            ) : (
              <span className="rounded-full bg-emerald-400/20 px-2.5 py-0.5 font-semibold text-emerald-200">
                Saldo saludable
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Assigned Packages & Balance History (Admin/Reception) */}
      {canSeeFinance ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <Package className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">
                Paquetes asignados ({studentPackages.length})
              </h2>
            </div>
            {studentPackages.length === 0 ? (
              <p className="text-sm text-slate-500">
                Aún no tiene paquetes asignados.
              </p>
            ) : (
              <div className="space-y-3">
                {studentPackages.map((sp) => (
                  <div
                    key={sp.id}
                    className="rounded-xl border border-slate-200 p-3.5 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {sp.package_name}
                      </span>
                      <StatusBadge
                        tone={
                          sp.status === "active"
                            ? "emerald"
                            : sp.status === "expired"
                              ? "rose"
                              : "neutral"
                        }
                      >
                        {sp.status === "active"
                          ? "Activo"
                          : sp.status === "exhausted"
                            ? "Agotado"
                            : sp.status === "expired"
                              ? "Vencido"
                              : "Cancelado"}
                      </StatusBadge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>
                        Restante:{" "}
                        <strong>{formatMinutes(sp.remaining_minutes)}</strong> /{" "}
                        {formatMinutes(sp.total_minutes)}
                      </span>
                      <span>Asignado: {formatDate(sp.assigned_at)}</span>
                      <span>
                        Vence: {sp.expires_at ? formatDate(sp.expires_at) : "Sin vencimiento"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <History className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">
                Historial inmutable de saldo
              </h2>
            </div>
            {movements.length === 0 ? (
              <p className="text-sm text-slate-500">
                No hay movimientos registrados todavía.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto pr-1">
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
                      {formatDateTime(m.created_at)} · Saldo resultante:{" "}
                      <strong>{formatMinutes(m.balance_after_minutes)}</strong>
                      {m.recorder?.full_name
                        ? ` · Por ${m.recorder.full_name}`
                        : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Attendances & Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <CalendarDays className="h-5 w-5 text-sky-700" />
            <h2 className="text-base font-bold text-slate-900">
              Historial de asistencias recientes
            </h2>
          </div>
          {attendances.length === 0 ? (
            <p className="text-sm text-slate-500">
              Sin registros de asistencia.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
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
                      {formatDate(a.class?.class_date)} · Descontado:{" "}
                      {formatMinutes(a.charged_minutes)}
                    </p>
                    {a.notes ? (
                      <p className="text-slate-500 italic mt-0.5">{a.notes}</p>
                    ) : null}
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

        {canSeeFinance ? (
          <section className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <CreditCard className="h-5 w-5 text-sky-700" />
              <h2 className="text-base font-bold text-slate-900">
                Pagos registrados
              </h2>
            </div>
            {payments.length === 0 ? (
              <p className="text-sm text-slate-500">
                Sin pagos registrados para este alumno.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {formatCurrency(p.amount, p.currency)} · {p.payment_method}
                      </p>
                      <p className="text-slate-500">
                        {formatDate(p.payment_date)}
                        {p.student_package?.package_name
                          ? ` · ${p.student_package.package_name}`
                          : ""}
                        {p.reference ? ` · Ref: ${p.reference}` : ""}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        p.status === "paid"
                          ? "emerald"
                          : p.status === "pending"
                            ? "amber"
                            : "rose"
                      }
                    >
                      {PAYMENT_STATUS_LABELS[p.status]}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
