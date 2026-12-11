"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  cancelEnrollmentAction,
  createRecurrenceAndGenerateAction,
  enrollStudentAction,
  regenerateRecurrenceAction,
  saveClassAction,
} from "@/actions/classes";
import {
  addDaysISO,
  CLASS_STATUS_LABELS,
  formatDate,
  formatMinutes,
  formatTime,
  getLevelInfo,
  startOfWeekISO,
  todayISO,
  WEEKDAY_SHORT,
} from "@/lib/format";
import type {
  ClassRecurrenceRule,
  ClassSession,
  Instructor,
  Student,
  SwimmingLevel,
  UserRole,
} from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";

type ViewMode = "calendar" | "list" | "recurrence";

export function ClassesClient({
  classes,
  recurrenceRules,
  instructors,
  students,
  levels,
  defaultDurationMinutes,
  role,
}: {
  classes: ClassSession[];
  recurrenceRules: ClassRecurrenceRule[];
  instructors: Pick<Instructor, "id" | "full_name" | "is_active">[];
  students: Pick<Student, "id" | "full_name" | "level_code" | "status" | "balance_minutes">[];
  levels: SwimmingLevel[];
  defaultDurationMinutes: number;
  role: UserRole;
}) {
  const router = useRouter();
  const canManage = role === "admin" || role === "reception";

  const [view, setView] = useState<ViewMode>("calendar");
  const [weekStart, setWeekStart] = useState(() => startOfWeekISO(todayISO()));
  const [instructorFilter, setInstructorFilter] = useState("all");
  const [levelFilter, setLevelFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassSession | null>(null);
  const [cTitle, setCTitle] = useState("");
  const [cDate, setCDate] = useState(todayISO());
  const [cStart, setCStart] = useState("09:00");
  const [cEnd, setCEnd] = useState("10:00");
  const [cInst, setCInst] = useState("");
  const [cLevel, setCLevel] = useState(levels[0]?.code ?? "principiante");
  const [cCapacity, setCCapacity] = useState("6");
  const [cLane, setCLane] = useState("");
  const [cStatus, setCStatus] = useState<"scheduled" | "completed" | "cancelled">(
    "scheduled"
  );
  const [cNotes, setCNotes] = useState("");
  const [cSaving, setCSaving] = useState(false);

  // Recurrence modal
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [rTitle, setRTitle] = useState("");
  const [rInst, setRInst] = useState("");
  const [rLevel, setRLevel] = useState(levels[0]?.code ?? "principiante");
  const [rDays, setRDays] = useState<number[]>([1, 3, 5]);
  const [rStart, setRStart] = useState("08:00");
  const [rEnd, setREnd] = useState("09:00");
  const [rCapacity, setRCapacity] = useState("6");
  const [rLane, setRLane] = useState("");
  const [rStartDate, setRStartDate] = useState(todayISO());
  const [rEndDate, setREndDate] = useState(() => addDaysISO(todayISO(), 28));
  const [rNotes, setRNotes] = useState("");
  const [rSaving, setRSaving] = useState(false);

  // Enrollment modal
  const [enrollModalClassId, setEnrollModalClassId] = useState<string | null>(
    null
  );
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [enrollBusy, setEnrollBusy] = useState(false);

  const activeInstructors = instructors.filter((i) => i.is_active);
  const activeStudents = students.filter((s) => s.status === "active");

  const filteredClasses = useMemo(() => {
    return classes.filter((c) => {
      if (instructorFilter !== "all" && c.instructor_id !== instructorFilter)
        return false;
      if (levelFilter !== "all" && c.level_code !== levelFilter) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (view === "list" && dateFilter && c.class_date !== dateFilter)
        return false;
      return true;
    });
  }, [classes, instructorFilter, levelFilter, statusFilter, view, dateFilter]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysISO(weekStart, i)),
    [weekStart]
  );

  const enrollClass = useMemo(
    () => classes.find((c) => c.id === enrollModalClassId) ?? null,
    [classes, enrollModalClassId]
  );

  function computeEndTime(startHHMM: string, durationMins: number): string {
    const [h, m] = startHHMM.split(":").map(Number);
    const total = (h * 60 + m + durationMins) % (24 * 60);
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  function openNewClass(dateOverride?: string) {
    setEditingClass(null);
    setCTitle("");
    setCDate(dateOverride ?? todayISO());
    setCStart("09:00");
    setCEnd(computeEndTime("09:00", defaultDurationMinutes));
    setCInst(activeInstructors[0]?.id ?? "");
    setCLevel(levels[0]?.code ?? "principiante");
    setCCapacity("6");
    setCLane("");
    setCStatus("scheduled");
    setCNotes("");
    setClassModalOpen(true);
  }

  function openEditClass(cls: ClassSession) {
    setEditingClass(cls);
    setCTitle(cls.title);
    setCDate(cls.class_date);
    setCStart(formatTime(cls.start_time));
    setCEnd(formatTime(cls.end_time));
    setCInst(cls.instructor_id ?? "");
    setCLevel(cls.level_code);
    setCCapacity(String(cls.capacity));
    setCLane(cls.lane_or_pool ?? "");
    setCStatus(cls.status);
    setCNotes(cls.notes ?? "");
    setClassModalOpen(true);
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    setCSaving(true);
    setFeedback(null);
    const res = await saveClassAction({
      id: editingClass?.id,
      title: cTitle,
      class_date: cDate,
      start_time: cStart,
      end_time: cEnd,
      instructor_id: cInst,
      level_code: cLevel,
      capacity: Number(cCapacity),
      lane_or_pool: cLane,
      status: cStatus,
      notes: cNotes,
      mark_as_exception: Boolean(editingClass?.recurrence_rule_id),
    });
    setCSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo guardar." });
      return;
    }
    setClassModalOpen(false);
    setFeedback({ type: "success", text: res.message ?? "Clase guardada." });
    router.refresh();
  }

  function toggleRecDay(day: number) {
    setRDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  }

  async function handleSaveRecurrence(e: React.FormEvent) {
    e.preventDefault();
    setRSaving(true);
    setFeedback(null);
    const res = await createRecurrenceAndGenerateAction({
      title: rTitle,
      instructor_id: rInst,
      level_code: rLevel,
      days_of_week: rDays,
      start_time: rStart,
      end_time: rEnd,
      capacity: Number(rCapacity),
      lane_or_pool: rLane,
      start_date: rStartDate,
      end_date: rEndDate,
      notes: rNotes,
    });
    setRSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Error en recurrencia." });
      return;
    }
    setRecModalOpen(false);
    setRTitle("");
    setFeedback({ type: "success", text: res.message ?? "Clases generadas." });
    router.refresh();
  }

  async function handleRegenerate(ruleId: string) {
    setFeedback(null);
    const res = await regenerateRecurrenceAction(ruleId);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Sincronizado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al sincronizar." });
    }
  }

  async function handleEnroll() {
    if (!enrollClass || !selectedStudentId) return;
    setEnrollBusy(true);
    setFeedback(null);
    const res = await enrollStudentAction(enrollClass.id, selectedStudentId);
    setEnrollBusy(false);
    if (res.ok) {
      setSelectedStudentId("");
      setFeedback({ type: "success", text: res.message ?? "Inscrito." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al inscribir." });
    }
  }

  async function handleCancelEnroll(studentId: string) {
    if (!enrollClass) return;
    setEnrollBusy(true);
    setFeedback(null);
    const res = await cancelEnrollmentAction(enrollClass.id, studentId);
    setEnrollBusy(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Cancelado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al cancelar." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Horarios y Clases
          </h1>
          <p className="text-sm text-slate-500">
            {role === "instructor"
              ? "Consulta tus clases asignadas y accede directamente a pasar lista."
              : "Administra clases, recurrencias semanales, excepciones e inscripciones con control de cupo."}
          </p>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRecModalOpen(true)}
              className="btn-secondary"
            >
              <Repeat className="h-4 w-4" /> Recurrencia semanal
            </button>
            <button
              type="button"
              onClick={() => openNewClass()}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" /> Nueva clase
            </button>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* View Switcher + Filters */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {[
              { id: "calendar", label: "Calendario semanal", icon: CalendarDays },
              { id: "list", label: "Lista", icon: List },
              ...(canManage
                ? [{ id: "recurrence", label: `Recurrencias (${recurrenceRules.length})`, icon: Repeat }]
                : []),
            ].map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setView(v.id as ViewMode)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    view === v.id
                      ? "bg-white text-sky-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {v.label}
                </button>
              );
            })}
          </div>

          {view === "calendar" ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setWeekStart(addDaysISO(weekStart, -7))}
                className="btn-secondary py-1.5 px-2.5"
                aria-label="Semana anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setWeekStart(startOfWeekISO(todayISO()))}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Esta semana
              </button>
              <button
                type="button"
                onClick={() => setWeekStart(addDaysISO(weekStart, 7))}
                className="btn-secondary py-1.5 px-2.5"
                aria-label="Semana siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="text-xs font-semibold text-slate-600 hidden sm:inline">
                {formatDate(weekDays[0])} — {formatDate(weekDays[6])}
              </span>
            </div>
          ) : null}
        </div>

        {view !== "recurrence" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            <select
              value={instructorFilter}
              onChange={(e) => setInstructorFilter(e.target.value)}
              className="input-field"
              aria-label="Filtrar por instructor"
            >
              <option value="all">Todos los instructores</option>
              {instructors.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.full_name}
                </option>
              ))}
            </select>

            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="input-field"
              aria-label="Filtrar por nivel"
            >
              <option value="all">Todos los niveles</option>
              {levels.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input-field"
              aria-label="Filtrar por estado"
            >
              <option value="all">Todos los estados</option>
              <option value="scheduled">Programadas</option>
              <option value="completed">Completadas</option>
              <option value="cancelled">Canceladas</option>
            </select>

            {view === "list" ? (
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="input-field"
                aria-label="Filtrar por fecha"
              />
            ) : (
              <div className="text-xs text-slate-500 flex items-center">
                Mostrando semana del {formatDate(weekDays[0])} al{" "}
                {formatDate(weekDays[6])}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* CALENDAR VIEW */}
      {view === "calendar" ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((dayISO) => {
            const dObj = new Date(`${dayISO}T12:00:00`);
            const dow = dObj.getDay();
            const isToday = dayISO === todayISO();
            const dayClasses = filteredClasses
              .filter((c) => c.class_date === dayISO)
              .sort((a, b) => a.start_time.localeCompare(b.start_time));

            return (
              <div
                key={dayISO}
                className={`rounded-2xl border p-3 flex flex-col min-h-[220px] ${
                  isToday
                    ? "border-sky-400 bg-sky-50/40"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                  <div>
                    <p
                      className={`text-xs font-bold uppercase ${
                        isToday ? "text-sky-700" : "text-slate-500"
                      }`}
                    >
                      {WEEKDAY_SHORT[dow]}
                    </p>
                    <p className="text-sm font-bold text-slate-900">
                      {dayISO.slice(8, 10)}/{dayISO.slice(5, 7)}
                    </p>
                  </div>
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() => openNewClass(dayISO)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-sky-100 hover:text-sky-700 cursor-pointer"
                      title="Agregar clase en este día"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                <div className="space-y-2 flex-1">
                  {dayClasses.length === 0 ? (
                    <p className="text-[11px] text-slate-400 py-4 text-center">
                      Sin clases
                    </p>
                  ) : (
                    dayClasses.map((cls) => {
                      const level = getLevelInfo(levels, cls.level_code);
                      const enrolledCount = (cls.enrollments ?? []).filter(
                        (e) => e.status === "enrolled"
                      ).length;
                      return (
                        <div
                          key={cls.id}
                          className={`rounded-xl border p-2.5 text-xs space-y-1.5 transition ${
                            cls.status === "cancelled"
                              ? "border-slate-200 bg-slate-100 opacity-60"
                              : "border-slate-200 bg-white hover:border-sky-300 shadow-2xs"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-sky-800">
                              {formatTime(cls.start_time)}-{formatTime(cls.end_time)}
                            </span>
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: level.color }}
                              title={level.name}
                            />
                          </div>
                          <p className="font-semibold text-slate-900 leading-snug">
                            {cls.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {cls.instructor?.full_name ?? "Sin instructor"}
                          </p>
                          <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                            <span className="text-[11px] font-semibold text-slate-600">
                              {enrolledCount}/{cls.capacity}
                            </span>
                            <div className="flex items-center gap-1">
                              {canManage ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setEnrollModalClassId(cls.id)}
                                    className="rounded p-1 text-slate-500 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                                    title="Inscribir alumnos"
                                  >
                                    <Users className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditClass(cls)}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                    title="Editar clase"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              ) : null}
                              <Link
                                href={`/asistencia?clase=${cls.id}`}
                                className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                                title="Pasar lista"
                              >
                                <CheckSquare className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* LIST VIEW */}
      {view === "list" ? (
        filteredClasses.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No hay clases para los filtros elegidos"
            description="Crea una clase individual o genera una serie semanal recurrente."
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Fecha y Horario</th>
                    <th className="px-4 py-3 text-left">Clase / Nivel</th>
                    <th className="px-4 py-3 text-left">Instructor</th>
                    <th className="px-4 py-3 text-left">Cupo</th>
                    <th className="px-4 py-3 text-left">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredClasses.map((cls) => {
                    const level = getLevelInfo(levels, cls.level_code);
                    const enrolledCount = (cls.enrollments ?? []).filter(
                      (e) => e.status === "enrolled"
                    ).length;
                    const pct = Math.min(
                      100,
                      Math.round((enrolledCount / cls.capacity) * 100)
                    );
                    return (
                      <tr key={cls.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-slate-900">
                            {formatDate(cls.class_date)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatTime(cls.start_time)} -{" "}
                            {formatTime(cls.end_time)} ({cls.duration_minutes} min)
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900">
                              {cls.title}
                            </span>
                            {cls.is_exception ? (
                              <StatusBadge tone="amber">Excepción</StatusBadge>
                            ) : null}
                            {cls.is_demo ? <DemoBadge /> : null}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                            <span
                              className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                              style={{ backgroundColor: level.color }}
                            >
                              {level.name}
                            </span>
                            {cls.lane_or_pool ? (
                              <span>{cls.lane_or_pool}</span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-sm text-slate-700">
                          {cls.instructor?.full_name ?? "Sin asignar"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="w-28">
                            <div className="flex justify-between text-xs font-semibold text-slate-700">
                              <span>
                                {enrolledCount} / {cls.capacity}
                              </span>
                              <span>{pct}%</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  enrolledCount >= cls.capacity
                                    ? "bg-rose-500"
                                    : "bg-sky-600"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={
                              cls.status === "scheduled"
                                ? "sky"
                                : cls.status === "completed"
                                  ? "emerald"
                                  : "rose"
                            }
                          >
                            {CLASS_STATUS_LABELS[cls.status]}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canManage ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setEnrollModalClassId(cls.id)}
                                  className="btn-secondary text-xs py-1.5 px-2.5"
                                >
                                  <Users className="h-3.5 w-3.5" /> Cupos
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditClass(cls)}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                                  title="Editar"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                              </>
                            ) : null}
                            <Link
                              href={`/asistencia?clase=${cls.id}`}
                              className="btn-primary text-xs py-1.5 px-2.5"
                            >
                              <CheckSquare className="h-3.5 w-3.5" /> Lista
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* RECURRENCE RULES VIEW */}
      {view === "recurrence" && canManage ? (
        recurrenceRules.length === 0 ? (
          <EmptyState
            icon={Repeat}
            title="Sin series semanales creadas"
            description="Crea una regla recurrente (por ejemplo Lunes, Miércoles y Viernes) para generar clases automáticamente sin duplicados."
            action={
              <button
                type="button"
                onClick={() => setRecModalOpen(true)}
                className="btn-primary"
              >
                <Repeat className="h-4 w-4" /> Crear recurrencia semanal
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recurrenceRules.map((rule) => {
              const level = getLevelInfo(levels, rule.level_code);
              return (
                <div key={rule.id} className="card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900">
                          {rule.title}
                        </h3>
                        {rule.is_demo ? <DemoBadge /> : null}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Instructor: {rule.instructor?.full_name ?? "Sin asignar"} ·{" "}
                        {level.name}
                      </p>
                    </div>
                    <StatusBadge tone="sky">
                      {formatTime(rule.start_time)} - {formatTime(rule.end_time)}
                    </StatusBadge>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {rule.days_of_week.map((d) => (
                      <span
                        key={d}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                      >
                        {WEEKDAY_SHORT[d]}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-600">
                    <span>
                      Del {formatDate(rule.start_date)} al{" "}
                      {formatDate(rule.end_date)} · Cupo {rule.capacity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRegenerate(rule.id)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Sincronizar sin duplicar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {/* MODAL: Create / Edit Single Class */}
      {classModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingClass ? "Editar clase" : "Programar nueva clase"}
                </h2>
                {editingClass?.recurrence_rule_id ? (
                  <p className="text-xs text-amber-700">
                    Esta clase pertenece a una serie semanal; los cambios se marcarán como excepción individual.
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="space-y-4">
              <div>
                <label className="label-field">Título de la clase *</label>
                <input
                  type="text"
                  required
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                  placeholder="Ej. Natación Infantil Nivel 1"
                  className="input-field"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-field">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={cDate}
                    onChange={(e) => setCDate(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Inicio *</label>
                  <input
                    type="time"
                    required
                    value={cStart}
                    onChange={(e) => {
                      setCStart(e.target.value);
                      if (!editingClass && e.target.value) {
                        setCEnd(
                          computeEndTime(e.target.value, defaultDurationMinutes)
                        );
                      }
                    }}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Fin *</label>
                  <input
                    type="time"
                    required
                    value={cEnd}
                    onChange={(e) => setCEnd(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Instructor</label>
                  <select
                    value={cInst}
                    onChange={(e) => setCInst(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Sin asignar</option>
                    {activeInstructors.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-field">Nivel *</label>
                  <select
                    value={cLevel}
                    onChange={(e) => setCLevel(e.target.value)}
                    className="input-field"
                  >
                    {levels.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-field">Cupo máximo *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    value={cCapacity}
                    onChange={(e) => setCCapacity(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Carril / Piscina</label>
                  <input
                    type="text"
                    value={cLane}
                    onChange={(e) => setCLane(e.target.value)}
                    placeholder="Carril 1"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Estado</label>
                  <select
                    value={cStatus}
                    onChange={(e) =>
                      setCStatus(
                        e.target.value as "scheduled" | "completed" | "cancelled"
                      )
                    }
                    className="input-field"
                  >
                    <option value="scheduled">Programada</option>
                    <option value="completed">Completada</option>
                    <option value="cancelled">Cancelada</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label-field">Notas</label>
                <textarea
                  rows={2}
                  value={cNotes}
                  onChange={(e) => setCNotes(e.target.value)}
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={cSaving} className="btn-primary">
                  {cSaving ? "Guardando..." : "Guardar clase"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* MODAL: Create Weekly Recurrence */}
      {recModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                Crear serie semanal recurrente
              </h2>
              <button
                type="button"
                onClick={() => setRecModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRecurrence} className="space-y-4">
              <div>
                <label className="label-field">Nombre de la serie *</label>
                <input
                  type="text"
                  required
                  value={rTitle}
                  onChange={(e) => setRTitle(e.target.value)}
                  placeholder="Ej. Principiantes L-M-V 08:00"
                  className="input-field"
                />
              </div>

              <div>
                <label className="label-field">Días de la semana *</label>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                    const selected = rDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleRecDay(d)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                          selected
                            ? "bg-sky-600 text-white border-sky-600"
                            : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {WEEKDAY_SHORT[d]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Desde fecha *</label>
                  <input
                    type="date"
                    required
                    value={rStartDate}
                    onChange={(e) => setRStartDate(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Hasta fecha *</label>
                  <input
                    type="date"
                    required
                    value={rEndDate}
                    onChange={(e) => setREndDate(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Hora inicio *</label>
                  <input
                    type="time"
                    required
                    value={rStart}
                    onChange={(e) => setRStart(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Hora fin *</label>
                  <input
                    type="time"
                    required
                    value={rEnd}
                    onChange={(e) => setREnd(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Instructor</label>
                  <select
                    value={rInst}
                    onChange={(e) => setRInst(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Sin asignar</option>
                    {activeInstructors.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-field">Nivel *</label>
                  <select
                    value={rLevel}
                    onChange={(e) => setRLevel(e.target.value)}
                    className="input-field"
                  >
                    {levels.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-field">Cupo *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    value={rCapacity}
                    onChange={(e) => setRCapacity(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Carril / Piscina</label>
                  <input
                    type="text"
                    value={rLane}
                    onChange={(e) => setRLane(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>

              <div>
                <label className="label-field">Notas de la serie</label>
                <input
                  type="text"
                  value={rNotes}
                  onChange={(e) => setRNotes(e.target.value)}
                  placeholder="Opcional"
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRecModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={rSaving} className="btn-primary">
                  {rSaving ? "Generando..." : "Crear y generar clases"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* MODAL: Enrollments Management */}
      {enrollClass ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Inscripciones — {enrollClass.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {formatDate(enrollClass.class_date)} ·{" "}
                  {formatTime(enrollClass.start_time)} -{" "}
                  {formatTime(enrollClass.end_time)} · Cupo{" "}
                  {(enrollClass.enrollments ?? []).filter(
                    (e) => e.status === "enrolled"
                  ).length}{" "}
                  / {enrollClass.capacity}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnrollModalClassId(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {enrollClass.status === "scheduled" ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="input-field flex-1"
                >
                  <option value="">Seleccionar alumno activo para inscribir...</option>
                  {activeStudents
                    .filter(
                      (s) =>
                        !(enrollClass.enrollments ?? []).some(
                          (e) => e.student_id === s.id && e.status === "enrolled"
                        )
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} (Saldo: {formatMinutes(s.balance_minutes)})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={handleEnroll}
                  disabled={enrollBusy || !selectedStudentId}
                  className="btn-primary shrink-0"
                >
                  <UserPlus className="h-4 w-4" /> Inscribir
                </button>
              </div>
            ) : (
              <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-3">
                Solo se pueden agregar inscripciones a clases con estado Programada.
              </p>
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(enrollClass.enrollments ?? []).filter(
                (e) => e.status === "enrolled"
              ).length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  Todavía no hay alumnos inscritos en esta clase.
                </p>
              ) : (
                (enrollClass.enrollments ?? [])
                  .filter((e) => e.status === "enrolled")
                  .map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {e.student?.full_name ?? "Alumno"}
                        </p>
                        <p className="text-xs text-slate-500">
                          Saldo:{" "}
                          <strong>
                            {formatMinutes(e.student?.balance_minutes)}
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCancelEnroll(e.student_id)}
                        disabled={enrollBusy}
                        className="text-xs font-semibold text-rose-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserMinus className="h-3.5 w-3.5" /> Cancelar cupo
                      </button>
                    </div>
                  ))
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <Link
                href={`/asistencia?clase=${enrollClass.id}`}
                className="text-sm font-semibold text-sky-700 hover:underline"
              >
                Ir a pasar lista →
              </Link>
              <button
                type="button"
                onClick={() => setEnrollModalClassId(null)}
                className="btn-secondary"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
