"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Save,
  X,
} from "lucide-react";
import { saveClassAttendanceBatchAction } from "@/actions/attendance";
import { useViewMode } from "@/components/ui/ViewModeProvider";
import {
  ATTENDANCE_STATUS_LABELS,
  computeExpectedChargeMinutes,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatTime,
  getLevelInfo,
} from "@/lib/format";
import type {
  AttendanceDeductionRules,
  AttendanceStatus,
  ClassSession,
  SwimmingLevel,
  UserRole,
} from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";

const STATUS_OPTIONS: { value: AttendanceStatus; short: string; color: string }[] = [
  { value: "present", short: "Presente", color: "bg-emerald-600 text-white border-emerald-600" },
  { value: "late", short: "Tarde", color: "bg-amber-500 text-white border-amber-500" },
  { value: "absent", short: "Ausente", color: "bg-rose-600 text-white border-rose-600" },
  { value: "cancelled_on_time", short: "Cancel. a tiempo", color: "bg-slate-600 text-white border-slate-600" },
  { value: "cancelled_late", short: "Cancel. tardía", color: "bg-orange-600 text-white border-orange-600" },
  { value: "excused", short: "Justificada", color: "bg-indigo-600 text-white border-indigo-600" },
];

interface DraftRow {
  student_id: string;
  student_name: string;
  balance_minutes: number;
  status: AttendanceStatus;
  time_mode: "scheduled_duration" | "actual_minutes";
  actual_minutes: string;
  notes: string;
  previous_charged: number;
  custom_minutes: string;
  already_recorded: boolean;
  recorded_by_label: string | null;
  recorded_at: string | null;
  last_movement_id: string | null;
}

export function AttendanceClient({
  classes,
  rules,
  levels,
  allowNegativeBalance,
  defaultTimeMode = "scheduled_duration",
  noShowAction = "consume_credit",
  lateCancelAction = "consume_credit",
  role,
  initialClassId,
}: {
  classes: ClassSession[];
  rules: AttendanceDeductionRules;
  levels: SwimmingLevel[];
  allowNegativeBalance: boolean;
  defaultTimeMode?: "scheduled_duration" | "actual_minutes";
  noShowAction?: "consume_credit" | "keep_credit";
  lateCancelAction?: "consume_credit" | "keep_credit";
  role: UserRole;
  initialClassId?: string;
}) {
  const router = useRouter();
  const { easyMode } = useViewMode();
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [dateFilter, setDateFilter] = useState("");
  const [selectedClassId, setSelectedClassId] = useState(
    initialClassId && classes.some((c) => c.id === initialClassId)
      ? initialClassId
      : classes[0]?.id ?? ""
  );
  const [markCompleted, setMarkCompleted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const visibleClasses = useMemo(() => {
    if (!dateFilter) return classes;
    return classes.filter((c) => c.class_date === dateFilter);
  }, [classes, dateFilter]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId]
  );

  const baseDrafts = useMemo<DraftRow[]>(() => {
    if (!selectedClass) return [];
    const enrolled = (selectedClass.enrollments ?? []).filter(
      (e) => e.status === "enrolled"
    );
    const existingMap = new Map(
      (selectedClass.attendances ?? []).map((a) => [a.student_id, a])
    );

    const rows: DraftRow[] = enrolled.map((e) => {
      const existing = existingMap.get(e.student_id);
      return {
        student_id: e.student_id,
        student_name: e.student?.full_name ?? "Alumno",
        balance_minutes: e.student?.balance_minutes ?? 0,
        status: existing?.status ?? "present",
        time_mode: existing?.time_mode ?? defaultTimeMode,
        actual_minutes:
          existing?.actual_minutes != null
            ? String(existing.actual_minutes)
            : String(selectedClass.duration_minutes),
        notes: existing?.notes ?? "",
        previous_charged: existing?.charged_minutes ?? 0,
        custom_minutes: "",
        already_recorded: Boolean(existing),
        recorded_by_label:
          existing?.recorder?.full_name || existing?.recorder?.email || null,
        recorded_at: existing?.updated_at || existing?.recorded_at || null,
        last_movement_id: existing?.last_movement_id ?? null,
      };
    });

    for (const att of selectedClass.attendances ?? []) {
      if (!rows.some((r) => r.student_id === att.student_id)) {
        rows.push({
          student_id: att.student_id,
          student_name: att.student?.full_name ?? "Alumno",
          balance_minutes: att.student?.balance_minutes ?? 0,
          status: att.status,
          time_mode: att.time_mode ?? defaultTimeMode,
          actual_minutes:
            att.actual_minutes != null
              ? String(att.actual_minutes)
              : String(selectedClass.duration_minutes),
          notes: att.notes ?? "",
          previous_charged: att.charged_minutes,
          custom_minutes: "",
          already_recorded: true,
          recorded_by_label:
            att.recorder?.full_name || att.recorder?.email || null,
          recorded_at: att.updated_at || att.recorded_at || null,
          last_movement_id: att.last_movement_id ?? null,
        });
      }
    }

    return rows;
  }, [selectedClass, defaultTimeMode]);

  const [editsByKey, setEditsByKey] = useState<
    Record<
      string,
      Partial<
        Pick<
          DraftRow,
          "status" | "time_mode" | "actual_minutes" | "notes" | "custom_minutes"
        >
      >
    >
  >({});

  const drafts = useMemo<DraftRow[]>(() => {
    if (!selectedClass) return [];
    return baseDrafts.map((row) => {
      const patch = editsByKey[`${selectedClass.id}:${row.student_id}`];
      return patch ? { ...row, ...patch } : row;
    });
  }, [baseDrafts, editsByKey, selectedClass]);

  function updateRow(
    studentId: string,
    patch: Partial<
      Pick<
        DraftRow,
        "status" | "time_mode" | "actual_minutes" | "notes" | "custom_minutes"
      >
    >
  ) {
    if (!selectedClass) return;
    const key = `${selectedClass.id}:${studentId}`;
    setEditsByKey((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }

  function computeRowExpectedMinutes(row: DraftRow, classDuration: number) {
    if (role !== "instructor" && row.custom_minutes.trim() !== "") {
      return Math.max(0, Number(row.custom_minutes) || 0);
    }
    if (row.status === "absent" && noShowAction === "keep_credit") return 0;
    if (row.status === "cancelled_late" && lateCancelAction === "keep_credit")
      return 0;

    const rule = rules[row.status];
    if (!rule?.deduct) return 0;

    if (row.time_mode === "actual_minutes") {
      return Math.max(0, Number(row.actual_minutes) || 0);
    }
    return computeExpectedChargeMinutes(classDuration, row.status, rules);
  }

  async function handleSave() {
    if (!selectedClass || drafts.length === 0) return;
    setSaving(true);
    setFeedback(null);

    const res = await saveClassAttendanceBatchAction({
      class_id: selectedClass.id,
      mark_class_completed: markCompleted,
      entries: drafts.map((d) => ({
        student_id: d.student_id,
        status: d.status,
        notes: d.notes,
        time_mode: d.time_mode,
        actual_minutes:
          d.time_mode === "actual_minutes"
            ? Math.max(0, Number(d.actual_minutes) || 0)
            : null,
        custom_minutes:
          d.custom_minutes.trim() !== "" ? Number(d.custom_minutes) : null,
      })),
    });

    setSaving(false);
    if (res.ok) {
      setEditsByKey((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((k) => {
          if (k.startsWith(`${selectedClass.id}:`)) delete next[k];
        });
        return next;
      });
      setFeedback({ type: "success", text: res.message ?? "Asistencia guardada." });
      router.refresh();
    } else {
      setFeedback({
        type: "error",
        text: res.error ?? "Error al guardar la asistencia.",
      });
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Control de Asistencia
        </h1>
        <p className="text-sm text-slate-500">
          Elige consumir la duración programada o el tiempo real asistido. Cada descuento o corrección queda auditado sin duplicar cobros.
        </p>
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Class Selector */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="label-field">Filtrar por fecha</label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label-field">Seleccionar clase</label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setFeedback(null);
            }}
            className="input-field"
          >
            <option value="">Selecciona una clase...</option>
            {visibleClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {formatDate(c.class_date)} · {formatTime(c.start_time)}-
                {formatTime(c.end_time)} — {c.title} (
                {c.instructor?.full_name ?? "Sin instructor"})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!selectedClass ? (
        <EmptyState
          icon={CheckSquare}
          title="Selecciona una clase para pasar lista"
          description="Elige una sesión programada arriba para ver los alumnos inscritos y registrar su asistencia."
          action={
            <Link href="/clases" className="btn-primary">
              Ir a Horarios y Clases
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="card p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-gradient-to-r from-sky-50 to-white">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedClass.title}
                </h2>
                {selectedClass.is_demo ? <DemoBadge /> : null}
                <StatusBadge tone="sky">
                  Duración: {formatMinutes(selectedClass.duration_minutes)}
                </StatusBadge>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {formatDate(selectedClass.class_date)} ·{" "}
                {formatTime(selectedClass.start_time)} -{" "}
                {formatTime(selectedClass.end_time)} · Nivel:{" "}
                <strong>
                  {getLevelInfo(levels, selectedClass.level_code).name}
                </strong>{" "}
                · Instructor:{" "}
                <strong>
                  {selectedClass.instructor?.full_name ?? "Sin asignar"}
                </strong>
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
              <Info className="h-4 w-4 text-sky-600 shrink-0" />
              <span>
                Saldo negativo:{" "}
                <strong>{allowNegativeBalance ? "Permitido" : "Bloqueado"}</strong>
              </span>
            </div>
          </div>

          {drafts.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No hay alumnos inscritos en esta clase"
              description="Inscribe alumnos desde Horarios y Clases o espera reservas desde el portal de clientes."
              action={
                role !== "instructor" ? (
                  <Link href="/clases" className="btn-primary">
                    Gestionar inscripciones
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="divide-y divide-slate-100">
                {drafts.map((row) => {
                  const expectedMinutes = computeRowExpectedMinutes(
                    row,
                    selectedClass.duration_minutes
                  );
                  const netDelta = expectedMinutes - row.previous_charged;
                  const projectedBalance = row.balance_minutes - netDelta;
                  const insufficient =
                    !allowNegativeBalance &&
                    netDelta > 0 &&
                    projectedBalance < 0;

                  return (
                    <div
                      key={row.student_id}
                      className="p-4 sm:p-5 space-y-3 hover:bg-slate-50/50 transition"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">
                              {row.student_name}
                            </span>
                            {row.already_recorded ? (
                              <StatusBadge tone="emerald">
                                <CheckCircle2 className="h-3 w-3" /> Registrada (
                                {formatMinutes(row.previous_charged)} cobrados)
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">Sin registrar</StatusBadge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Saldo actual:{" "}
                            <strong
                              className={
                                row.balance_minutes <= 0
                                  ? "text-rose-600"
                                  : "text-slate-800"
                              }
                            >
                              {formatMinutes(row.balance_minutes)}
                            </strong>{" "}
                            · A cobrar:{" "}
                            <strong>{formatMinutes(expectedMinutes)}</strong>
                            {row.already_recorded && netDelta !== 0 ? (
                              <span
                                className={
                                  netDelta > 0
                                    ? " text-rose-600 font-semibold"
                                    : " text-emerald-700 font-semibold"
                                }
                              >
                                {" "}
                                (
                                {netDelta > 0
                                  ? `Ajuste adicional -${formatMinutes(netDelta)}`
                                  : `Devolución +${formatMinutes(Math.abs(netDelta))}`}
                                )
                              </span>
                            ) : row.already_recorded && netDelta === 0 ? (
                              <span className="text-slate-400">
                                {" "}
                                (sin cambio adicional en saldo)
                              </span>
                            ) : null}
                          </p>
                          {row.already_recorded && row.recorded_at ? (
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              Último registro: {formatDateTime(row.recorded_at)}
                              {row.recorded_by_label
                                ? ` por ${row.recorded_by_label}`
                                : ""}
                              {row.last_movement_id
                                ? ` · Mov. #${row.last_movement_id.slice(0, 8)}`
                                : ""}
                            </p>
                          ) : null}
                        </div>

                        {insufficient ? (
                          <div className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            Saldo insuficiente para este descuento
                          </div>
                        ) : null}
                      </div>

                      {/* Status Selector Buttons */}
                      {easyMode ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                {
                                  value: "present" as AttendanceStatus,
                                  label: "Vino",
                                  icon: Check,
                                  activeCls:
                                    "bg-emerald-600 text-white border-emerald-700 shadow-sm",
                                  idleCls:
                                    "bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100",
                                },
                                {
                                  value: "late" as AttendanceStatus,
                                  label: "Tarde",
                                  icon: Clock,
                                  activeCls:
                                    "bg-amber-500 text-white border-amber-600 shadow-sm",
                                  idleCls:
                                    "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100",
                                },
                                {
                                  value: "absent" as AttendanceStatus,
                                  label: "Faltó",
                                  icon: X,
                                  activeCls:
                                    "bg-rose-600 text-white border-rose-700 shadow-sm",
                                  idleCls:
                                    "bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100",
                                },
                              ] as const
                            ).map((btn) => {
                              const Icon = btn.icon;
                              const isSelected = row.status === btn.value;
                              return (
                                <button
                                  key={btn.value}
                                  type="button"
                                  onClick={() =>
                                    updateRow(row.student_id, {
                                      status: btn.value,
                                    })
                                  }
                                  className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-2xl border-2 px-2 py-3.5 min-h-[56px] text-base font-extrabold transition cursor-pointer ${
                                    isSelected ? btn.activeCls : btn.idleCls
                                  }`}
                                >
                                  <Icon className="h-5 w-5 shrink-0" />
                                  <span>{btn.label}</span>
                                </button>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRows((prev) => ({
                                ...prev,
                                [row.student_id]: !prev[row.student_id],
                              }))
                            }
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700 hover:underline cursor-pointer"
                          >
                            {expandedRows[row.student_id] ? (
                              <>
                                <ChevronUp className="h-4 w-4" /> Ocultar más opciones
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-4 w-4" /> Más opciones (cancelación, minutos o nota)
                              </>
                            )}
                          </button>

                          {expandedRows[row.student_id] ? (
                            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
                              <div className="flex flex-wrap gap-2">
                                {STATUS_OPTIONS.filter(
                                  (o) =>
                                    o.value !== "present" &&
                                    o.value !== "late" &&
                                    o.value !== "absent"
                                ).map((opt) => {
                                  const active = row.status === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.student_id, {
                                          status: opt.value,
                                        })
                                      }
                                      className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold transition cursor-pointer ${
                                        active
                                          ? opt.color
                                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                      }`}
                                    >
                                      {rules[opt.value]?.label ||
                                        ATTENDANCE_STATUS_LABELS[opt.value]}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <select
                                  value={row.time_mode}
                                  onChange={(e) =>
                                    updateRow(row.student_id, {
                                      time_mode: e.target.value as
                                        | "scheduled_duration"
                                        | "actual_minutes",
                                    })
                                  }
                                  aria-label="Modo de tiempo a descontar"
                                  className="input-field"
                                >
                                  <option value="scheduled_duration">
                                    Duración normal ({selectedClass.duration_minutes} min)
                                  </option>
                                  <option value="actual_minutes">
                                    Tiempo real asistido (min)
                                  </option>
                                </select>

                                {row.time_mode === "actual_minutes" ? (
                                  <input
                                    type="number"
                                    min={0}
                                    max={360}
                                    value={row.actual_minutes}
                                    onChange={(e) =>
                                      updateRow(row.student_id, {
                                        actual_minutes: e.target.value,
                                      })
                                    }
                                    placeholder="Minutos reales"
                                    className="input-field"
                                  />
                                ) : null}
                              </div>

                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) =>
                                  updateRow(row.student_id, {
                                    notes: e.target.value,
                                  })
                                }
                                placeholder="Nota opcional sobre la clase..."
                                className="input-field"
                              />
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-1.5">
                            {STATUS_OPTIONS.map((opt) => {
                              const active = row.status === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    updateRow(row.student_id, {
                                      status: opt.value,
                                    })
                                  }
                                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                                    active
                                      ? opt.color
                                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                  }`}
                                >
                                  {rules[opt.value]?.label ||
                                    ATTENDANCE_STATUS_LABELS[opt.value]}
                                </button>
                              );
                            })}
                          </div>

                          {/* Time Mode (Scheduled vs Actual) + Notes */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                            <div className="sm:col-span-4 flex items-center gap-2">
                              <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <select
                                value={row.time_mode}
                                onChange={(e) =>
                                  updateRow(row.student_id, {
                                    time_mode: e.target.value as
                                      | "scheduled_duration"
                                      | "actual_minutes",
                                  })
                                }
                                aria-label="Modo de tiempo a descontar"
                                className="input-field py-2 text-xs"
                              >
                                <option value="scheduled_duration">
                                  Duración programada ({selectedClass.duration_minutes} min)
                                </option>
                                <option value="actual_minutes">
                                  Tiempo real asistido (min)
                                </option>
                              </select>
                            </div>

                            {row.time_mode === "actual_minutes" ? (
                              <div className="sm:col-span-2">
                                <input
                                  type="number"
                                  min={0}
                                  max={360}
                                  value={row.actual_minutes}
                                  onChange={(e) =>
                                    updateRow(row.student_id, {
                                      actual_minutes: e.target.value,
                                    })
                                  }
                                  placeholder="Min reales"
                                  className="input-field py-2 text-xs"
                                />
                              </div>
                            ) : null}

                            <div
                              className={
                                row.time_mode === "actual_minutes"
                                  ? "sm:col-span-6"
                                  : "sm:col-span-8"
                              }
                            >
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) =>
                                  updateRow(row.student_id, {
                                    notes: e.target.value,
                                  })
                                }
                                placeholder="Notas de la sesión (opcional)..."
                                className="input-field py-2 text-xs"
                              />
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {role !== "instructor" ? (
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={markCompleted}
                      onChange={(e) => setMarkCompleted(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600"
                    />
                    Marcar esta clase como completada al guardar
                  </label>
                ) : (
                  <span className="text-xs text-slate-500">
                    Guardar nuevamente no duplicará descuentos en el saldo.
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="btn-primary"
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Guardando asistencia..." : "Guardar asistencia"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
