"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  List,
  MapPin,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  formatDate,
  formatDateTime,
  formatMinutes,
  formatTime,
  getLevelInfo,
  todayInTimezoneISO,
} from "@/lib/format";
import type {
  AcademySettings,
  ClientAvailableClass,
  Student,
  SwimmingLevel,
} from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { useViewMode } from "@/components/ui/ViewModeProvider";

type CalendarView = "month" | "week" | "list";
type QuickFilter = "all" | "available" | "mine";

const WEEKDAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
const WEEKDAY_FULL = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function toIsoUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysUtc(iso: string, days: number): string {
  const d = parseIsoUtc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoUtc(d);
}

function getMondayOfWeek(iso: string): string {
  const d = parseIsoUtc(iso);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return toIsoUtc(d);
}

function buildMonthGrid(year: number, monthIndex: number): string[] {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const firstIso = toIsoUtc(firstDay);
  const gridStart = getMondayOfWeek(firstIso);

  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
  const lastDow = lastDay.getUTCDay();
  const trailing = lastDow === 0 ? 0 : 7 - lastDow;
  const totalDays =
    Math.round(
      (lastDay.getTime() - parseIsoUtc(gridStart).getTime()) / 86_400_000
    ) +
    1 +
    trailing;

  const cells: string[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    cells.push(addDaysUtc(gridStart, i));
  }
  return cells;
}

function formatLongSpanishDay(iso: string): string {
  const d = parseIsoUtc(iso);
  const wd = WEEKDAY_FULL[d.getUTCDay()];
  const dayNum = d.getUTCDate();
  const month = MONTH_NAMES[d.getUTCMonth()]?.toLowerCase() ?? "";
  return `${wd} ${dayNum} de ${month}`;
}

function formatWeekRangeLabel(mondayIso: string): string {
  const sundayIso = addDaysUtc(mondayIso, 6);
  const s = parseIsoUtc(mondayIso);
  const e = parseIsoUtc(sundayIso);
  const sDay = s.getUTCDate();
  const eDay = e.getUTCDate();
  const sMonth = MONTH_NAMES[s.getUTCMonth()]?.slice(0, 3).toLowerCase() ?? "";
  const eMonth = MONTH_NAMES[e.getUTCMonth()]?.slice(0, 3).toLowerCase() ?? "";
  if (s.getUTCMonth() === e.getUTCMonth()) {
    return `${sDay} – ${eDay} ${eMonth} ${e.getUTCFullYear()}`;
  }
  return `${sDay} ${sMonth} – ${eDay} ${eMonth} ${e.getUTCFullYear()}`;
}

export function ClientBookingCalendar({
  classes,
  student,
  settings,
  levelInfo,
  lateCancelPolicyText,
  renderedAtMs,
  actionBusy,
  onBook,
  onCancel,
}: {
  classes: ClientAvailableClass[];
  student: Student;
  settings: AcademySettings;
  levelInfo: SwimmingLevel;
  lateCancelPolicyText: string;
  renderedAtMs: number;
  actionBusy: boolean;
  onBook: (cls: ClientAvailableClass) => Promise<{ ok: boolean; error?: string }>;
  onCancel: (
    cls: ClientAvailableClass,
    reason: string
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { easyMode } = useViewMode();
  const todayIso = useMemo(
    () => todayInTimezoneISO(settings.timezone),
    [settings.timezone]
  );

  // Exact class start timestamp in ms (derived from server-computed cancel_deadline + notice hours in academy timezone)
  const noticeMs = (settings.cancellation_notice_hours ?? 24) * 3_600_000;
  function hasClassStarted(cls: ClientAvailableClass): boolean {
    const deadlineMs = new Date(cls.cancel_deadline).getTime();
    if (Number.isNaN(deadlineMs)) return false;
    return deadlineMs + noticeMs <= renderedAtMs;
  }

  // Pick smart default selected date: today if it has at least 1 class that hasn't started yet,
  // otherwise the first upcoming date with a future class.
  const initialDate = useMemo(() => {
    const noticeOffset = (settings.cancellation_notice_hours ?? 24) * 3_600_000;
    const isFuture = (c: ClientAvailableClass) => {
      const ms = new Date(c.cancel_deadline).getTime();
      return Number.isNaN(ms) ? true : ms + noticeOffset > renderedAtMs;
    };
    if (classes.some((c) => c.class_date === todayIso && isFuture(c))) {
      return todayIso;
    }
    const nextFuture = classes.find((c) => isFuture(c));
    return nextFuture?.class_date ?? classes[0]?.class_date ?? todayIso;
  }, [classes, todayIso, settings.cancellation_notice_hours, renderedAtMs]);

  const [view, setView] = useState<CalendarView>("month");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [cursorDate, setCursorDate] = useState<string>(initialDate);
  const [activeClass, setActiveClass] = useState<ClientAvailableClass | null>(
    null
  );
  const [cancelReason, setCancelReason] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);

  const filteredClasses = useMemo(() => {
    const noticeOffset = (settings.cancellation_notice_hours ?? 24) * 3_600_000;
    return classes.filter((cls) => {
      if (quickFilter === "mine") {
        return cls.my_status === "enrolled" || cls.my_status === "waitlisted";
      }
      if (quickFilter === "available") {
        const deadlineMs = new Date(cls.cancel_deadline).getTime();
        const started =
          !Number.isNaN(deadlineMs) && deadlineMs + noticeOffset <= renderedAtMs;
        if (started) return false;
        const spots = Math.max(0, cls.capacity - cls.enrolled_count);
        const compatible =
          !settings.enforce_level_compatibility ||
          cls.level_code === student.level_code;
        return (
          cls.my_status !== "enrolled" &&
          cls.my_status !== "waitlisted" &&
          compatible &&
          (spots > 0 || settings.enable_waitlist)
        );
      }
      return true;
    });
  }, [classes, quickFilter, settings, student.level_code, renderedAtMs]);

  const classesByDate = useMemo(() => {
    const map = new Map<string, ClientAvailableClass[]>();
    for (const cls of filteredClasses) {
      const list = map.get(cls.class_date) ?? [];
      list.push(cls);
      map.set(cls.class_date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.start_time.localeCompare(b.start_time));
    }
    return map;
  }, [filteredClasses]);

  const myBookingsCount = useMemo(
    () =>
      classes.filter(
        (c) => c.my_status === "enrolled" || c.my_status === "waitlisted"
      ).length,
    [classes]
  );

  const cursorParsed = parseIsoUtc(cursorDate);
  const cursorYear = cursorParsed.getUTCFullYear();
  const cursorMonth = cursorParsed.getUTCMonth();

  const monthCells = useMemo(
    () => buildMonthGrid(cursorYear, cursorMonth),
    [cursorYear, cursorMonth]
  );

  const weekStartIso = useMemo(() => getMondayOfWeek(cursorDate), [cursorDate]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysUtc(weekStartIso, i)),
    [weekStartIso]
  );

  const selectedDayClasses = useMemo(
    () => classesByDate.get(selectedDate) ?? [],
    [classesByDate, selectedDate]
  );

  const listDates = useMemo(
    () => Array.from(classesByDate.keys()).sort(),
    [classesByDate]
  );

  function goPrev() {
    if (view === "week") {
      const next = addDaysUtc(weekStartIso, -7);
      setCursorDate(next);
      setSelectedDate(next);
    } else {
      const prevMonth = new Date(Date.UTC(cursorYear, cursorMonth - 1, 1));
      const iso = toIsoUtc(prevMonth);
      setCursorDate(iso);
    }
  }

  function goNext() {
    if (view === "week") {
      const next = addDaysUtc(weekStartIso, 7);
      setCursorDate(next);
      setSelectedDate(next);
    } else {
      const nextMonth = new Date(Date.UTC(cursorYear, cursorMonth + 1, 1));
      const iso = toIsoUtc(nextMonth);
      setCursorDate(iso);
    }
  }

  function goToday() {
    setCursorDate(todayIso);
    setSelectedDate(todayIso);
  }

  function openClassModal(cls: ClientAvailableClass) {
    setCancelReason("");
    setModalError(null);
    setActiveClass(cls);
  }

  async function handleConfirmBook() {
    if (!activeClass) return;
    setModalError(null);
    const res = await onBook(activeClass);
    if (res.ok) {
      setActiveClass(null);
    } else {
      setModalError(
        res.error || "No se pudo completar la inscripción a esta clase."
      );
    }
  }

  async function handleConfirmCancel() {
    if (!activeClass) return;
    setModalError(null);
    const res = await onCancel(activeClass, cancelReason);
    if (res.ok) {
      setActiveClass(null);
      setCancelReason("");
    } else {
      setModalError(res.error || "No se pudo cancelar esta reserva.");
    }
  }

  function getClassStatusMeta(cls: ClientAvailableClass) {
    const clsLevel = getLevelInfo(settings.swimming_levels, cls.level_code);
    const spotsLeft = Math.max(0, cls.capacity - cls.enrolled_count);
    const isFull = spotsLeft === 0;
    const isBooked = cls.my_status === "enrolled";
    const isWaitlisted = cls.my_status === "waitlisted";
    const started = hasClassStarted(cls);
    const incompatible =
      settings.enforce_level_compatibility &&
      cls.level_code !== student.level_code;
    const studentInactive = student.status !== "active";
    const insufficientBalance =
      !settings.allow_negative_balance &&
      student.balance_minutes < cls.duration_minutes;

    // Exact human-readable blocking reason when the client cannot enroll
    let blockReason: { short: string; title: string; detail: string } | null =
      null;
    if (!isBooked && !isWaitlisted) {
      if (started) {
        blockReason = {
          short: "Ya comenzó",
          title: "Esta clase ya comenzó o finalizó",
          detail: `La sesión inició el ${formatDate(cls.class_date)} a las ${formatTime(cls.start_time)} (hora de la academia). Elige otro día u horario futuro para inscribirte.`,
        };
      } else if (studentInactive) {
        blockReason = {
          short: "Ficha inactiva",
          title: "Tu ficha de alumno no está activa",
          detail: `Tu ficha figura como ${student.status === "paused" ? "en pausa" : "inactiva"}. Contacta a la academia para reactivarla y poder reservar.`,
        };
      } else if (incompatible) {
        blockReason = {
          short: `Nivel ${clsLevel.name}`,
          title: "Nivel de natación diferente al requerido",
          detail: `Esta clase es exclusiva para nivel ${clsLevel.name} y tu perfil actual está en nivel ${levelInfo.name}.`,
        };
      } else if (insufficientBalance) {
        blockReason = {
          short: "Saldo insuficiente",
          title: "No tienes saldo suficiente para esta clase",
          detail: `Tienes ${formatMinutes(student.balance_minutes)} disponibles y esta clase requiere ${formatMinutes(cls.duration_minutes)}. Contacta a la academia para renovar o agregar horas a tu paquete.`,
        };
      } else if (isFull && !settings.enable_waitlist) {
        blockReason = {
          short: "Sin cupo",
          title: "La clase está llena",
          detail: `Alcanzó su cupo máximo de ${cls.capacity} alumnos y la academia no tiene lista de espera activa.`,
        };
      }
    }

    if (isBooked) {
      return {
        spotsLeft,
        isFull,
        isBooked,
        isWaitlisted,
        started,
        incompatible,
        insufficientBalance,
        blockReason,
        pillCls:
          "bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200/80",
        dotCls: "bg-emerald-500",
        cardBorder: "border-emerald-300 bg-emerald-50/35",
      };
    }
    if (isWaitlisted) {
      return {
        spotsLeft,
        isFull,
        isBooked,
        isWaitlisted,
        started,
        incompatible,
        insufficientBalance,
        blockReason,
        pillCls:
          "bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200/80",
        dotCls: "bg-amber-500",
        cardBorder: "border-amber-300 bg-amber-50/35",
      };
    }
    if (started) {
      return {
        spotsLeft,
        isFull,
        isBooked,
        isWaitlisted,
        started,
        incompatible,
        insufficientBalance,
        blockReason,
        pillCls:
          "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200/70 line-through decoration-slate-400",
        dotCls: "bg-slate-400",
        cardBorder: "border-slate-200 bg-slate-50/80 opacity-85",
      };
    }
    if (isFull) {
      return {
        spotsLeft,
        isFull,
        isBooked,
        isWaitlisted,
        started,
        incompatible,
        insufficientBalance,
        blockReason,
        pillCls:
          "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100",
        dotCls: "bg-rose-400",
        cardBorder: "border-slate-200 bg-slate-50/60",
      };
    }
    return {
      spotsLeft,
      isFull,
      isBooked,
      isWaitlisted,
      started,
      incompatible,
      insufficientBalance,
      blockReason,
      pillCls: "bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100",
      dotCls: "bg-sky-500",
      cardBorder: "border-slate-200 bg-white hover:border-sky-300",
    };
  }

  function renderClassScheduleCard(cls: ClientAvailableClass) {
    const clsLevel = getLevelInfo(settings.swimming_levels, cls.level_code);
    const meta = getClassStatusMeta(cls);
    const occPct =
      cls.capacity > 0
        ? Math.min(100, Math.round((cls.enrolled_count / cls.capacity) * 100))
        : 0;

    return (
      <div
        key={cls.id}
        onClick={() => openClassModal(cls)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openClassModal(cls);
          }
        }}
        className={`rounded-2xl border p-4 sm:p-5 transition cursor-pointer shadow-2xs hover:shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${meta.cardBorder}`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          {/* Left Time Block */}
          <div
            className="shrink-0 rounded-xl px-3 py-2 text-center border bg-white min-w-[82px]"
            style={{ borderLeftWidth: "4px", borderLeftColor: clsLevel.color }}
          >
            <p className="text-sm font-extrabold text-slate-900 leading-tight">
              {formatTime(cls.start_time)}
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              {formatTime(cls.end_time)}
            </p>
            <p className="text-[10px] font-semibold text-sky-700 mt-0.5">
              {cls.duration_minutes} min
            </p>
          </div>

          {/* Middle Info */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-slate-900 text-base leading-snug">
                {cls.title}
              </h4>
              <span
                className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: clsLevel.color }}
              >
                {clsLevel.name}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                {cls.instructor_name ?? "Instructor por asignar"}
              </span>
              {cls.lane_or_pool ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {cls.lane_or_pool}
                </span>
              ) : null}
            </div>

            {/* Visual Occupancy Mini-Bar */}
            <div className="flex items-center gap-2.5 pt-0.5">
              <div className="h-1.5 w-24 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    meta.isFull ? "bg-rose-500" : "bg-sky-500"
                  }`}
                  style={{ width: `${occPct}%` }}
                />
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {cls.enrolled_count}/{cls.capacity} lugares
                {cls.waitlist_count > 0
                  ? ` · ${cls.waitlist_count} en espera`
                  : ""}
              </span>
            </div>

            {meta.blockReason ? (
              <p className="text-xs font-medium text-rose-700 flex items-center gap-1.5 pt-0.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {meta.blockReason.title}
              </p>
            ) : null}
          </div>
        </div>

        {/* Right Action */}
        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70">
          {meta.isBooked ? (
            <StatusBadge tone="emerald">
              <CheckCircle2 className="h-3.5 w-3.5" /> Inscrito
            </StatusBadge>
          ) : meta.isWaitlisted ? (
            <StatusBadge tone="amber">
              Espera #{cls.my_waitlist_position}
            </StatusBadge>
          ) : meta.started ? (
            <StatusBadge tone="neutral">Ya comenzó</StatusBadge>
          ) : meta.isFull ? (
            <StatusBadge tone="rose">Clase llena</StatusBadge>
          ) : (
            <StatusBadge tone="sky">
              {meta.spotsLeft} {meta.spotsLeft === 1 ? "cupo" : "cupos"}
            </StatusBadge>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openClassModal(cls);
            }}
            className={
              meta.isBooked || meta.isWaitlisted
                ? "rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                : meta.blockReason
                  ? "rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                  : "btn-primary text-xs py-2 px-4"
            }
          >
            {meta.isBooked || meta.isWaitlisted
              ? meta.started
                ? "Ver detalle"
                : "Ver / Cancelar"
              : meta.blockReason
                ? `Ver motivo (${meta.blockReason.short})`
                : meta.isFull
                  ? "Lista de espera"
                  : "Inscribirme"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Calendar Header & Controls */}
      <div className="card p-4 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Navigation (Prev / Title / Next / Today) */}
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={goPrev}
                className="rounded-lg p-2 text-slate-700 hover:bg-white hover:shadow-2xs transition cursor-pointer"
                aria-label={view === "week" ? "Semana anterior" : "Mes anterior"}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={goToday}
                className="rounded-lg px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-white transition cursor-pointer"
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={goNext}
                className="rounded-lg p-2 text-slate-700 hover:bg-white hover:shadow-2xs transition cursor-pointer"
                aria-label={
                  view === "week" ? "Semana siguiente" : "Mes siguiente"
                }
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 capitalize pl-1">
              {view === "week"
                ? formatWeekRangeLabel(weekStartIso)
                : view === "list"
                  ? "Próximas clases"
                  : `${MONTH_NAMES[cursorMonth]} ${cursorYear}`}
            </h2>
          </div>

          {/* View Switcher (Mes / Semana / Lista) */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start md:self-auto">
            {(
              [
                { id: "month" as CalendarView, label: "Mes", icon: CalendarIcon },
                { id: "week" as CalendarView, label: "Semana", icon: CalendarDays },
                { id: "list" as CalendarView, label: "Lista", icon: List },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = view === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setView(opt.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-white text-sky-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Filters + Color Legend */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all" as QuickFilter, label: `Todas (${classes.length})` },
                { id: "available" as QuickFilter, label: "Con cupo" },
                {
                  id: "mine" as QuickFilter,
                  label: `Mis reservas (${myBookingsCount})`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setQuickFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                  quickFilter === f.id
                    ? "bg-sky-600 text-white shadow-2xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              Inscrito
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              Disponible
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              Espera
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
              Llena
            </span>
          </div>
        </div>
      </div>

      {/* VIEW 1: MONTHLY VISUAL CALENDAR + SELECTED DAY SCHEDULE */}
      {view === "month" ? (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            {/* Weekday Header */}
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
              {WEEKDAY_SHORT.map((day) => (
                <div
                  key={day}
                  className="py-2.5 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80">
              {monthCells.map((iso) => {
                const cellDate = parseIsoUtc(iso);
                const inCurrentMonth = cellDate.getUTCMonth() === cursorMonth;
                const dayNum = cellDate.getUTCDate();
                const dayClasses = classesByDate.get(iso) ?? [];
                const isToday = iso === todayIso;
                const isSelected = iso === selectedDate;
                const hasBooked = dayClasses.some(
                  (c) => c.my_status === "enrolled"
                );

                return (
                  <div
                    key={iso}
                    onClick={() => setSelectedDate(iso)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedDate(iso);
                      }
                    }}
                    className={`min-h-[68px] sm:min-h-[112px] p-1.5 sm:p-2 transition cursor-pointer flex flex-col justify-between sm:justify-start gap-1 ${
                      isSelected
                        ? "bg-sky-50/90 ring-2 ring-inset ring-sky-500 z-10"
                        : inCurrentMonth
                          ? "bg-white hover:bg-slate-50/80"
                          : "bg-slate-50/70 text-slate-400"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs sm:text-sm font-bold ${
                          isToday
                            ? "bg-sky-600 text-white shadow-xs"
                            : isSelected
                              ? "text-sky-800"
                              : inCurrentMonth
                                ? "text-slate-800"
                                : "text-slate-400"
                        }`}
                      >
                        {dayNum}
                      </span>

                      {dayClasses.length > 0 ? (
                        <span
                          className={`sm:hidden inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                            hasBooked
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {dayClasses.length}
                        </span>
                      ) : null}
                    </div>

                    {/* Mobile compact color dots */}
                    {dayClasses.length > 0 ? (
                      <div className="flex sm:hidden items-center justify-center gap-1 pt-0.5">
                        {dayClasses.slice(0, 4).map((c) => {
                          const meta = getClassStatusMeta(c);
                          return (
                            <span
                              key={c.id}
                              className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`}
                            />
                          );
                        })}
                      </div>
                    ) : null}

                    {/* Desktop/Tablet inline class time pills */}
                    <div className="hidden sm:flex flex-col gap-1 mt-0.5">
                      {dayClasses.slice(0, easyMode ? 2 : 3).map((cls) => {
                        const meta = getClassStatusMeta(cls);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDate(iso);
                              openClassModal(cls);
                            }}
                            className={`w-full text-left rounded-lg border px-1.5 py-1 text-[11px] leading-tight font-semibold truncate transition cursor-pointer ${meta.pillCls}`}
                            title={`${formatTime(cls.start_time)} ${cls.title} (${cls.enrolled_count}/${cls.capacity})`}
                          >
                            <span className="font-extrabold">
                              {formatTime(cls.start_time)}
                            </span>{" "}
                            {cls.title}
                          </button>
                        );
                      })}
                      {dayClasses.length > (easyMode ? 2 : 3) ? (
                        <span className="text-[10px] font-bold text-sky-700 pl-1">
                          +{dayClasses.length - (easyMode ? 2 : 3)} más
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Day Schedule Panel */}
          <section className="card p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                  Horario del día seleccionado
                </p>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {formatLongSpanishDay(selectedDate)}
                  {selectedDate === todayIso ? (
                    <span className="ml-2 inline-flex items-center rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                      Hoy
                    </span>
                  ) : null}
                </h3>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                {selectedDayClasses.length === 0
                  ? "Sin clases este día"
                  : selectedDayClasses.length === 1
                    ? "1 clase disponible"
                    : `${selectedDayClasses.length} clases en este día`}
              </span>
            </div>

            {selectedDayClasses.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  No hay clases programadas para este día
                </p>
                <p className="text-xs text-slate-500">
                  Toca cualquier día con marca azul o verde en el calendario de arriba para ver sus horarios e inscribirte.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDayClasses.map((cls) => renderClassScheduleCard(cls))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* VIEW 2: WEEKLY VISUAL SCHEDULE */}
      {view === "week" ? (
        <div className="space-y-3">
          {/* Desktop 7-column week board */}
          <div className="hidden lg:grid grid-cols-7 gap-2.5">
            {weekDays.map((iso) => {
              const d = parseIsoUtc(iso);
              const dow = d.getUTCDay();
              const label = WEEKDAY_SHORT[dow === 0 ? 6 : dow - 1];
              const dayClasses = classesByDate.get(iso) ?? [];
              const isToday = iso === todayIso;

              return (
                <div
                  key={iso}
                  className={`card p-2.5 flex flex-col gap-2 min-h-[300px] ${
                    isToday ? "border-sky-400 bg-sky-50/30" : ""
                  }`}
                >
                  <div className="text-center pb-2 border-b border-slate-100">
                    <p className="text-[11px] font-bold uppercase text-slate-500">
                      {label}
                    </p>
                    <p
                      className={`mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold ${
                        isToday
                          ? "bg-sky-600 text-white"
                          : "text-slate-900"
                      }`}
                    >
                      {d.getUTCDate()}
                    </p>
                  </div>

                  {dayClasses.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-6">
                      Sin clases
                    </p>
                  ) : (
                    <div className="space-y-2 flex-1">
                      {dayClasses.map((cls) => {
                        const clsLevel = getLevelInfo(
                          settings.swimming_levels,
                          cls.level_code
                        );
                        const meta = getClassStatusMeta(cls);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => openClassModal(cls)}
                            className={`w-full text-left rounded-xl border p-2.5 space-y-1 transition cursor-pointer ${meta.pillCls}`}
                            style={{
                              borderLeftWidth: "4px",
                              borderLeftColor: clsLevel.color,
                            }}
                          >
                            <p className="text-[11px] font-extrabold">
                              {formatTime(cls.start_time)} -{" "}
                              {formatTime(cls.end_time)}
                            </p>
                            <p className="text-xs font-bold leading-snug line-clamp-2">
                              {cls.title}
                            </p>
                            <p className="text-[10px] opacity-80 truncate">
                              {cls.instructor_name ?? "Por asignar"}
                            </p>
                            <div className="pt-0.5 flex items-center justify-between text-[10px] font-bold">
                              <span>
                                {cls.enrolled_count}/{cls.capacity}
                              </span>
                              <span>
                                {meta.isBooked
                                  ? "✓ Inscrito"
                                  : meta.isWaitlisted
                                    ? `Espera #${cls.my_waitlist_position}`
                                    : meta.isFull
                                      ? "Llena"
                                      : `${meta.spotsLeft} disp.`}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Mobile/Tablet Vertical Week Timeline */}
          <div className="lg:hidden space-y-3">
            {weekDays.map((iso) => {
              const dayClasses = classesByDate.get(iso) ?? [];
              const isToday = iso === todayIso;
              return (
                <div
                  key={iso}
                  className={`card p-4 space-y-3 ${
                    isToday ? "border-sky-400" : ""
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h3 className="font-bold text-slate-900">
                      {formatLongSpanishDay(iso)}
                      {isToday ? (
                        <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                          Hoy
                        </span>
                      ) : null}
                    </h3>
                    <span className="text-xs text-slate-500 font-semibold">
                      {dayClasses.length} clase(s)
                    </span>
                  </div>
                  {dayClasses.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Sin clases este día.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {dayClasses.map((cls) => renderClassScheduleCard(cls))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* VIEW 3: GROUPED LIST */}
      {view === "list" ? (
        listDates.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No hay clases que coincidan con este filtro"
            description="Cambia el filtro arriba o consulta con la academia sobre próximos horarios."
          />
        ) : (
          <div className="space-y-4">
            {listDates.map((iso) => {
              const dayClasses = classesByDate.get(iso) ?? [];
              return (
                <section key={iso} className="space-y-2.5">
                  <h3 className="text-sm font-extrabold text-slate-700 px-1 flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-sky-600" />
                    {formatLongSpanishDay(iso)}
                    {iso === todayIso ? (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                        Hoy
                      </span>
                    ) : null}
                  </h3>
                  <div className="space-y-2.5">
                    {dayClasses.map((cls) => renderClassScheduleCard(cls))}
                  </div>
                </section>
              );
            })}
          </div>
        )
      ) : null}

      {/* UNIFIED CLASS DETAIL & BOOKING / CANCELLATION MODAL */}
      {activeClass ? (() => {
        const cls = activeClass;
        const clsLevel = getLevelInfo(settings.swimming_levels, cls.level_code);
        const meta = getClassStatusMeta(cls);
        const occPct =
          cls.capacity > 0
            ? Math.min(100, Math.round((cls.enrolled_count / cls.capacity) * 100))
            : 0;

        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4 backdrop-blur-xs overflow-y-auto"
            role="dialog"
            aria-modal="true"
            onClick={() => {
              if (!actionBusy) setActiveClass(null);
            }}
          >
            <div
              className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Colored Top Accent Header */}
              <div
                className="p-5 sm:p-6 text-white relative"
                style={{
                  background: `linear-gradient(135deg, #0c2d48 0%, ${clsLevel.color} 100%)`,
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveClass(null)}
                  disabled={actionBusy}
                  aria-label="Cerrar ventana"
                  className="absolute right-4 top-4 rounded-xl bg-white/15 p-2 text-white hover:bg-white/25 transition cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>

                <div className="pr-10 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex rounded-full bg-white/20 px-3 py-0.5 text-xs font-bold">
                      {clsLevel.name}
                    </span>
                    {meta.isBooked ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-0.5 text-xs font-bold text-white">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Ya estás inscrito
                      </span>
                    ) : meta.isWaitlisted ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-0.5 text-xs font-bold text-amber-950">
                        Lista de espera #{cls.my_waitlist_position}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-xl font-extrabold leading-tight">
                    {cls.title}
                  </h3>
                  <p className="text-sm text-white/90 font-medium">
                    {formatLongSpanishDay(cls.class_date)} ·{" "}
                    {formatDate(cls.class_date)}
                  </p>
                </div>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
                {/* Key Class Info Grid */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-sky-600" /> Horario
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-slate-900">
                      {formatTime(cls.start_time)} – {formatTime(cls.end_time)}
                    </p>
                    <p className="text-xs text-slate-500">
                      Duración: {cls.duration_minutes} min
                    </p>
                  </div>

                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500 flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-sky-600" /> Instructor
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-slate-900 truncate">
                      {cls.instructor_name ?? "Por asignar"}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {cls.lane_or_pool || "Piscina principal"}
                    </p>
                  </div>
                </div>

                {/* Capacity Bar */}
                <div className="rounded-2xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <Users className="h-4 w-4 text-sky-600" />
                      Ocupación: {cls.enrolled_count} de {cls.capacity} lugares
                    </span>
                    <span
                      className={
                        meta.isFull ? "text-rose-600" : "text-emerald-700"
                      }
                    >
                      {meta.isFull
                        ? "Clase llena"
                        : `${meta.spotsLeft} ${
                            meta.spotsLeft === 1
                              ? "cupo libre"
                              : "cupos libres"
                          }`}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        meta.isFull ? "bg-rose-500" : "bg-sky-600"
                      }`}
                      style={{ width: `${occPct}%` }}
                    />
                  </div>
                  {cls.waitlist_count > 0 ? (
                    <p className="text-xs text-amber-800 font-medium">
                      Actualmente hay {cls.waitlist_count} persona(s) en lista
                      de espera.
                    </p>
                  ) : null}
                </div>

                {/* Student & Balance Strip */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600">
                    Alumno: <strong className="text-slate-900">{student.full_name}</strong>
                  </span>
                  <span className="text-slate-600">
                    Saldo actual:{" "}
                    <strong
                      className={
                        student.balance_minutes <= 0
                          ? "text-rose-600"
                          : "text-emerald-700"
                      }
                    >
                      {formatMinutes(student.balance_minutes)}
                    </strong>
                  </span>
                </div>

                {/* Modal Error Banner (always visible inside the modal if server rejects booking/cancel) */}
                {modalError ? (
                  <div
                    role="alert"
                    className="rounded-2xl bg-rose-50 border-2 border-rose-300 p-3.5 text-xs sm:text-sm text-rose-900 flex items-start gap-2.5"
                  >
                    <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
                    <div>
                      <p className="font-bold">No se pudo completar la acción</p>
                      <p className="mt-0.5">{modalError}</p>
                    </div>
                  </div>
                ) : null}

                {/* Explicit Blocking Reason Alert (proactively tells user WHY they cannot enroll) */}
                {meta.blockReason ? (
                  <div
                    role="alert"
                    className="rounded-2xl bg-rose-50 border-2 border-rose-200 p-4 text-xs sm:text-sm text-rose-950 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
                    <div>
                      <p className="font-bold">{meta.blockReason.title}</p>
                      <p className="mt-0.5 text-rose-900/90 leading-relaxed">
                        {meta.blockReason.detail}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Cancellation Rule Box */}
                {meta.isBooked || meta.isWaitlisted ? (
                  <div className="space-y-3">
                    {meta.started && meta.isBooked ? (
                      <div className="rounded-2xl bg-slate-100 border border-slate-300 p-3.5 text-xs text-slate-700 flex items-start gap-2">
                        <Info className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
                        <p>
                          <strong>Clase ya iniciada:</strong> ya no es posible
                          cancelar esta reserva porque la sesión comenzó a las{" "}
                          {formatTime(cls.start_time)}.
                        </p>
                      </div>
                    ) : meta.isWaitlisted ? (
                      <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950">
                        Salir de la lista de espera no afecta tu saldo.
                      </div>
                    ) : cls.can_cancel_on_time ? (
                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900">
                        <strong>Dentro del plazo permitido:</strong> si cancelas
                        ahora (antes de {formatDateTime(cls.cancel_deadline)}),
                        no tendrás penalización y conservarás tu saldo intacto.
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
                        <strong>
                          Fuera del plazo de {settings.cancellation_notice_hours}{" "}
                          horas:
                        </strong>{" "}
                        según la regla de la academia, cancelar ahora{" "}
                        <strong>{lateCancelPolicyText}</strong>.
                      </div>
                    )}

                    {!(meta.started && meta.isBooked) ? (
                      <div>
                        <label className="label-field">
                          Motivo de cancelación (opcional)
                        </label>
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Ej. Contratiempo personal"
                          className="input-field"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 flex items-start gap-2">
                    <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Política de cancelación:</p>
                      <p className="mt-0.5">
                        Cancela sin penalización hasta{" "}
                        <strong>
                          {settings.cancellation_notice_hours} horas antes
                        </strong>{" "}
                        (límite: {formatDateTime(cls.cancel_deadline)}). Después
                        del plazo, la regla{" "}
                        <strong>{lateCancelPolicyText}</strong>.
                      </p>
                    </div>
                  </div>
                )}

                {/* Action Footer */}
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveClass(null)}
                    disabled={actionBusy}
                    className="btn-secondary w-full sm:w-auto"
                  >
                    Cerrar
                  </button>

                  {meta.isBooked || meta.isWaitlisted ? (
                    !(meta.started && meta.isBooked) ? (
                      <button
                        type="button"
                        onClick={handleConfirmCancel}
                        disabled={actionBusy}
                        className="btn-danger w-full sm:w-auto"
                      >
                        {actionBusy
                          ? "Cancelando..."
                          : meta.isWaitlisted
                            ? "Salir de lista de espera"
                            : "Cancelar mi reserva"}
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      onClick={handleConfirmBook}
                      disabled={actionBusy || Boolean(meta.blockReason)}
                      className="btn-primary w-full sm:w-auto"
                    >
                      {actionBusy
                        ? "Confirmando..."
                        : meta.blockReason
                          ? meta.blockReason.short
                          : meta.isFull
                            ? "Confirmar lista de espera"
                            : "Confirmar inscripción"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
