"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  CheckSquare,
  CreditCard,
  Download,
  Package,
  UserCog,
  Wallet,
} from "lucide-react";
import {
  ATTENDANCE_STATUS_LABELS,
  downloadCsvFile,
  firstDayOfMonthISO,
  formatCurrency,
  formatDate,
  formatMinutes,
  getLevelInfo,
  PAYMENT_STATUS_LABELS,
  STUDENT_STATUS_LABELS,
  todayISO,
} from "@/lib/format";
import type {
  AttendanceRecord,
  ClassSession,
  Instructor,
  PaymentRecord,
  Student,
  StudentPackage,
  SwimmingLevel,
} from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";

type ReportTab =
  | "asistencias"
  | "saldos"
  | "paquetes"
  | "pagos"
  | "instructores";

export function ReportsClient({
  academyName,
  attendances,
  students,
  instructors,
  studentPackages,
  payments,
  classes,
  levels,
  currency,
  lowBalanceThreshold,
}: {
  academyName: string;
  attendances: AttendanceRecord[];
  students: Student[];
  instructors: Pick<Instructor, "id" | "full_name">[];
  studentPackages: StudentPackage[];
  payments: PaymentRecord[];
  classes: ClassSession[];
  levels: SwimmingLevel[];
  currency: string;
  lowBalanceThreshold: number;
}) {
  const [tab, setTab] = useState<ReportTab>("asistencias");
  const [fromDate, setFromDate] = useState(() => firstDayOfMonthISO());
  const [toDate, setToDate] = useState(() => todayISO());
  const [studentFilter, setStudentFilter] = useState("all");
  const [instructorFilter, setInstructorFilter] = useState("all");

  const filteredStudents = useMemo(() => {
    if (studentFilter === "all") return students;
    return students.filter((s) => s.id === studentFilter);
  }, [students, studentFilter]);

  const filteredAttendances = useMemo(() => {
    return attendances.filter((a) => {
      const d = a.class?.class_date ?? a.recorded_at.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      if (studentFilter !== "all" && a.student_id !== studentFilter)
        return false;
      if (
        instructorFilter !== "all" &&
        a.class?.instructor?.id !== instructorFilter
      )
        return false;
      return true;
    });
  }, [attendances, fromDate, toDate, studentFilter, instructorFilter]);

  const filteredPackages = useMemo(() => {
    return studentPackages.filter((sp) => {
      const d = sp.assigned_at.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      if (studentFilter !== "all" && sp.student_id !== studentFilter)
        return false;
      return true;
    });
  }, [studentPackages, fromDate, toDate, studentFilter]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      const d = p.payment_date;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      if (studentFilter !== "all" && p.student_id !== studentFilter)
        return false;
      return true;
    });
  }, [payments, fromDate, toDate, studentFilter]);

  const instructorActivity = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        classesCount: number;
        completedCount: number;
        totalMinutes: number;
        attendancesCount: number;
      }
    >();
    classes.forEach((c) => {
      if (c.status === "cancelled") return;
      if (fromDate && c.class_date < fromDate) return;
      if (toDate && c.class_date > toDate) return;
      if (
        instructorFilter !== "all" &&
        c.instructor?.id !== instructorFilter
      )
        return;
      const key = c.instructor?.id ?? "unassigned";
      const name = c.instructor?.full_name ?? "Sin instructor asignado";
      const prev = map.get(key) ?? {
        name,
        classesCount: 0,
        completedCount: 0,
        totalMinutes: 0,
        attendancesCount: 0,
      };
      prev.classesCount += 1;
      if (c.status === "completed") prev.completedCount += 1;
      prev.totalMinutes += Number(c.duration_minutes ?? 0);
      prev.attendancesCount += (c.attendances ?? []).filter(
        (a) => a.status === "present" || a.status === "late"
      ).length;
      map.set(key, prev);
    });
    return Array.from(map.values()).sort(
      (a, b) => b.totalMinutes - a.totalMinutes
    );
  }, [classes, fromDate, toDate, instructorFilter]);

  function handleExportCsv() {
    const suffix = `${fromDate || "inicio"}_${toDate || "hoy"}`;
    if (tab === "asistencias") {
      downloadCsvFile(
        `reporte-asistencias-${suffix}.csv`,
        [
          "Fecha",
          "Clase",
          "Instructor",
          "Alumno",
          "Estado",
          "Minutos descontados",
          "Notas",
        ],
        filteredAttendances.map((a) => [
          a.class?.class_date ?? "",
          a.class?.title ?? "",
          a.class?.instructor?.full_name ?? "",
          a.student?.full_name ?? "",
          ATTENDANCE_STATUS_LABELS[a.status],
          a.charged_minutes,
          a.notes ?? "",
        ])
      );
    } else if (tab === "saldos") {
      downloadCsvFile(
        `reporte-saldos-${suffix}.csv`,
        [
          "Alumno",
          "Estado",
          "Nivel",
          "Saldo (minutos)",
          "Saldo legible",
          "Alerta saldo bajo",
          "Inscripción",
        ],
        filteredStudents.map((s) => [
          s.full_name,
          STUDENT_STATUS_LABELS[s.status],
          getLevelInfo(levels, s.level_code).name,
          s.balance_minutes,
          formatMinutes(s.balance_minutes),
          s.balance_minutes <= lowBalanceThreshold ? "Sí" : "No",
          s.enrolled_at,
        ])
      );
    } else if (tab === "paquetes") {
      downloadCsvFile(
        `reporte-paquetes-${suffix}.csv`,
        [
          "Fecha asignación",
          "Alumno",
          "Paquete",
          "Total minutos",
          "Minutos restantes",
          "Precio",
          "Vencimiento",
          "Estado",
        ],
        filteredPackages.map((sp) => [
          sp.assigned_at.slice(0, 10),
          sp.student?.full_name ?? "",
          sp.package_name,
          sp.total_minutes,
          sp.remaining_minutes,
          sp.price ?? "",
          sp.expires_at ?? "Sin vencimiento",
          sp.status,
        ])
      );
    } else if (tab === "pagos") {
      downloadCsvFile(
        `reporte-pagos-${suffix}.csv`,
        [
          "Fecha",
          "Alumno",
          "Paquete",
          "Método",
          "Estado",
          "Monto",
          "Moneda",
          "Referencia",
          "Notas",
        ],
        filteredPayments.map((p) => [
          p.payment_date,
          p.student?.full_name ?? "",
          p.student_package?.package_name ?? "",
          p.payment_method,
          PAYMENT_STATUS_LABELS[p.status],
          p.amount,
          p.currency,
          p.reference ?? "",
          p.notes ?? "",
        ])
      );
    } else {
      downloadCsvFile(
        `reporte-instructores-${suffix}.csv`,
        [
          "Instructor",
          "Clases programadas/impartidas",
          "Clases completadas",
          "Minutos totales",
          "Horas legibles",
          "Asistencias presentes/tarde",
        ],
        instructorActivity.map((i) => [
          i.name,
          i.classesCount,
          i.completedCount,
          i.totalMinutes,
          formatMinutes(i.totalMinutes),
          i.attendancesCount,
        ])
      );
    }
  }

  const paidRevenue = filteredPayments
    .filter((p) => p.status === "paid")
    .reduce((sum, p) => sum + Number(p.amount), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Reportes y Exportación
          </h1>
          <p className="text-sm text-slate-500">
            Academia: <strong>{academyName}</strong> · Filtra por período, instructor o alumno y exporta a CSV (UTF-8).
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="btn-primary"
        >
          <Download className="h-4 w-4" /> Exportar CSV actual
        </button>
      </div>

      {/* Filters: Period, Student & Instructor */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div>
          <label className="label-field">Desde</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="input-field"
          />
        </div>
        <div>
          <label className="label-field">Hasta</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="input-field"
          />
        </div>
        <div>
          <label className="label-field">Alumno / Cliente</label>
          <select
            value={studentFilter}
            onChange={(e) => setStudentFilter(e.target.value)}
            className="input-field"
          >
            <option value="all">Todos los alumnos</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-field">Instructor</label>
          <select
            value={instructorFilter}
            onChange={(e) => setInstructorFilter(e.target.value)}
            className="input-field"
          >
            <option value="all">Todos los instructores</option>
            {instructors.map((i) => (
              <option key={i.id} value={i.id}>
                {i.full_name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setFromDate(firstDayOfMonthISO());
              setToDate(todayISO());
              setStudentFilter("all");
              setInstructorFilter("all");
            }}
            className="btn-secondary text-xs flex-1"
          >
            Mes actual
          </button>
          <button
            type="button"
            onClick={() => {
              setFromDate("");
              setToDate("");
              setStudentFilter("all");
              setInstructorFilter("all");
            }}
            className="btn-secondary text-xs flex-1"
          >
            Todo
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "asistencias", label: `Asistencias (${filteredAttendances.length})`, icon: CheckSquare },
          { id: "saldos", label: `Saldos (${filteredStudents.length})`, icon: Wallet },
          { id: "paquetes", label: `Paquetes (${filteredPackages.length})`, icon: Package },
          { id: "pagos", label: `Pagos (${filteredPayments.length})`, icon: CreditCard },
          { id: "instructores", label: `Actividad Instructores (${instructorActivity.length})`, icon: UserCog },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as ReportTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer transition ${
                tab === t.id
                  ? "bg-sky-600 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB: Attendances */}
      {tab === "asistencias" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="card p-4">
              <p className="text-xs text-slate-500">Presentes</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">
                {filteredAttendances.filter((a) => a.status === "present").length}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Tarde</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">
                {filteredAttendances.filter((a) => a.status === "late").length}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Ausentes</p>
              <p className="text-2xl font-bold text-rose-600 mt-1">
                {filteredAttendances.filter((a) => a.status === "absent").length}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Horas descontadas</p>
              <p className="text-2xl font-bold text-sky-800 mt-1">
                {formatMinutes(
                  filteredAttendances.reduce(
                    (s, a) => s + Number(a.charged_minutes ?? 0),
                    0
                  )
                )}
              </p>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Fecha</th>
                    <th className="px-4 py-3 text-left">Clase</th>
                    <th className="px-4 py-3 text-left">Alumno</th>
                    <th className="px-4 py-3 text-left">Estado</th>
                    <th className="px-4 py-3 text-left">Descontado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredAttendances.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        Sin asistencias en el período seleccionado.
                      </td>
                    </tr>
                  ) : (
                    filteredAttendances.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 text-xs text-slate-500">
                          {formatDate(a.class?.class_date)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-800 font-medium">
                          {a.class?.title ?? "Clase"}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {a.student?.full_name ?? "Alumno"}
                        </td>
                        <td className="px-4 py-2.5">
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
                        </td>
                        <td className="px-4 py-2.5 text-xs font-semibold text-slate-700">
                          {formatMinutes(a.charged_minutes)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB: Balances */}
      {tab === "saldos" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Alumno</th>
                  <th className="px-4 py-3 text-left">Nivel</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                  <th className="px-4 py-3 text-right">Saldo disponible</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredStudents.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {s.full_name}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {getLevelInfo(levels, s.level_code).name}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        tone={s.status === "active" ? "emerald" : "neutral"}
                      >
                        {STUDENT_STATUS_LABELS[s.status]}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold">
                      <span
                        className={
                          s.balance_minutes <= 0
                            ? "text-rose-600"
                            : s.balance_minutes <= lowBalanceThreshold
                              ? "text-amber-700"
                              : "text-slate-900"
                        }
                      >
                        {formatMinutes(s.balance_minutes)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB: Packages */}
      {tab === "paquetes" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Asignación</th>
                  <th className="px-4 py-3 text-left">Alumno</th>
                  <th className="px-4 py-3 text-left">Paquete</th>
                  <th className="px-4 py-3 text-left">Restante / Total</th>
                  <th className="px-4 py-3 text-right">Precio</th>
                  <th className="px-4 py-3 text-left">Vence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredPackages.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Sin paquetes asignados en este período.
                    </td>
                  </tr>
                ) : (
                  filteredPackages.map((sp) => (
                    <tr key={sp.id}>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {formatDate(sp.assigned_at)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {sp.student?.full_name ?? "Alumno"}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {sp.package_name}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {formatMinutes(sp.remaining_minutes)} /{" "}
                        {formatMinutes(sp.total_minutes)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold">
                        {formatCurrency(sp.price, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {sp.expires_at ? formatDate(sp.expires_at) : "Sin límite"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB: Payments */}
      {tab === "pagos" ? (
        <div className="space-y-4">
          <div className="card p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-emerald-600" />
              <span className="text-sm font-semibold text-slate-700">
                Total recaudado (pagados) en el período:
              </span>
            </div>
            <span className="text-xl font-bold text-emerald-700">
              {formatCurrency(paidRevenue, currency)}
            </span>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Fecha</th>
                    <th className="px-4 py-3 text-left">Alumno</th>
                    <th className="px-4 py-3 text-left">Método</th>
                    <th className="px-4 py-3 text-left">Estado</th>
                    <th className="px-4 py-3 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        Sin pagos registrados en este período.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 text-xs text-slate-500">
                          {formatDate(p.payment_date)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {p.student?.full_name ?? "Alumno"}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">
                          {p.payment_method}
                        </td>
                        <td className="px-4 py-2.5">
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
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold">
                          {formatCurrency(p.amount, p.currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB: Instructor Activity */}
      {tab === "instructores" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Instructor</th>
                  <th className="px-4 py-3 text-right">Clases en período</th>
                  <th className="px-4 py-3 text-right">Completadas</th>
                  <th className="px-4 py-3 text-right">Horas impartidas</th>
                  <th className="px-4 py-3 text-right">Asistencias efectivas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {instructorActivity.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Sin actividad registrada en el período seleccionado.
                    </td>
                  </tr>
                ) : (
                  instructorActivity.map((row) => (
                    <tr key={row.name}>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {row.name}
                      </td>
                      <td className="px-4 py-3 text-right">{row.classesCount}</td>
                      <td className="px-4 py-3 text-right">
                        {row.completedCount}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-sky-800">
                        {formatMinutes(row.totalMinutes)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.attendancesCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
