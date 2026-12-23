"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  clearDemoDataAction,
  saveAcademySettingsAction,
  seedDemoDataAction,
} from "@/actions/settings";
import {
  useViewMode,
  ViewModeToggle,
} from "@/components/ui/ViewModeProvider";
import type {
  AcademySettings,
  AttendanceDeductionRules,
  AttendanceStatus,
  SwimmingLevel,
  UserRole,
} from "@/lib/types";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ToastBanner } from "@/components/ui/ToastBanner";

const STATUS_KEYS: AttendanceStatus[] = [
  "present",
  "late",
  "absent",
  "cancelled_on_time",
  "cancelled_late",
  "excused",
];

export function SettingsClient({
  settings,
  role,
  hasDemoData,
}: {
  settings: AcademySettings;
  role: UserRole;
  hasDemoData: boolean;
}) {
  const router = useRouter();
  const { easyMode } = useViewMode();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const isAdmin = role === "admin";

  const [academyName, setAcademyName] = useState(settings.academy_name);
  const [phone, setPhone] = useState(settings.academy_phone ?? "");
  const [email, setEmail] = useState(settings.academy_email ?? "");
  const [address, setAddress] = useState(settings.academy_address ?? "");
  const [timezone, setTimezone] = useState(settings.timezone);
  const [currency, setCurrency] = useState(settings.currency);
  const [defaultDuration, setDefaultDuration] = useState(
    String(settings.default_class_duration_minutes)
  );
  const [lowBalance, setLowBalance] = useState(
    String(settings.low_balance_threshold_minutes)
  );
  const [expiringDays, setExpiringDays] = useState(
    String(settings.expiring_soon_days)
  );
  const [cancelNoticeHours, setCancelNoticeHours] = useState(
    String(settings.cancellation_notice_hours)
  );
  const [allowNegative, setAllowNegative] = useState(
    settings.allow_negative_balance
  );
  const [enforceLevel, setEnforceLevel] = useState(
    settings.enforce_level_compatibility ?? false
  );
  const [enableWaitlist, setEnableWaitlist] = useState(
    settings.enable_waitlist ?? true
  );
  const [lateCancelAction, setLateCancelAction] = useState<
    "consume_credit" | "keep_credit"
  >(settings.late_cancellation_action ?? "consume_credit");
  const [noShowAction, setNoShowAction] = useState<
    "consume_credit" | "keep_credit"
  >(settings.no_show_action ?? "consume_credit");
  const [attendanceTimeMode, setAttendanceTimeMode] = useState<
    "scheduled_duration" | "actual_minutes"
  >(settings.attendance_time_mode ?? "scheduled_duration");
  const [policyNotes, setPolicyNotes] = useState(
    settings.cancellation_policy_notes ?? ""
  );
  const [methodsText, setMethodsText] = useState(
    settings.payment_methods.join(", ")
  );
  const [rules, setRules] = useState<AttendanceDeductionRules>(
    settings.attendance_deduction_rules
  );
  const [levels, setLevels] = useState<SwimmingLevel[]>(
    settings.swimming_levels
  );

  const [saving, setSaving] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function updateRule(
    key: AttendanceStatus,
    patch: Partial<AttendanceDeductionRules[AttendanceStatus]>
  ) {
    setRules((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }

  function addLevel() {
    const idx = levels.length + 1;
    setLevels((prev) => [
      ...prev,
      {
        code: `nivel_${idx}`,
        name: `Nuevo Nivel ${idx}`,
        color: "#0284c7",
        description: "",
      },
    ]);
  }

  function updateLevel(idx: number, patch: Partial<SwimmingLevel>) {
    setLevels((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, ...patch } : l))
    );
  }

  function removeLevel(idx: number) {
    if (levels.length <= 1) return;
    setLevels((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setFeedback(null);

    const res = await saveAcademySettingsAction({
      academy_name: academyName,
      academy_phone: phone,
      academy_email: email,
      academy_address: address,
      timezone,
      currency,
      default_class_duration_minutes: Number(defaultDuration),
      low_balance_threshold_minutes: Number(lowBalance),
      expiring_soon_days: Number(expiringDays),
      cancellation_notice_hours: Number(cancelNoticeHours),
      allow_negative_balance: allowNegative,
      enforce_level_compatibility: enforceLevel,
      enable_waitlist: enableWaitlist,
      late_cancellation_action: lateCancelAction,
      no_show_action: noShowAction,
      attendance_time_mode: attendanceTimeMode,
      cancellation_policy_notes: policyNotes,
      payment_methods: methodsText
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean),
      swimming_levels: levels,
      attendance_deduction_rules: rules,
    });
    setSaving(false);

    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Guardado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo guardar." });
    }
  }

  async function handleSeedDemo() {
    setDemoBusy(true);
    setFeedback(null);
    const res = await seedDemoDataAction();
    setDemoBusy(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Cargado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al cargar demo." });
    }
  }

  async function handleClearDemo() {
    setDemoBusy(true);
    setFeedback(null);
    const res = await clearDemoDataAction();
    setDemoBusy(false);
    setConfirmClearOpen(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Eliminado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al limpiar demo." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Configuración de la Academia
        </h1>
        <p className="text-sm text-slate-500">
          Reglas de negocio centralizadas para consumo de clases, alertas, niveles y políticas.
        </p>
      </div>

      {!isAdmin ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          Estás viendo la configuración en modo solo lectura. Solo un{" "}
          <strong>Administrador</strong> puede modificar estos parámetros.
        </div>
      ) : null}

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Personal Display Mode Preference (Saved per device) */}
      <section className="card p-5 sm:p-6 border-sky-200 bg-sky-50/50 space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <Eye className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Modo de vista en este dispositivo
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-relaxed">
              Activa el <strong>Modo Fácil</strong> para usar texto más grande,
              barra de botones fijos abajo en el celular, pase de lista en 1
              toque, tarjetas sin desplazamiento lateral y botones directos de
              Llamada/WhatsApp. Puedes activarlo o quitarlo en cualquier momento.
            </p>
          </div>
        </div>
        <div>
          <ViewModeToggle variant="card" />
        </div>
      </section>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* General Info */}
        <section className="card p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Datos generales de la academia
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-field">Nombre de la academia *</label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={academyName}
                onChange={(e) => setAcademyName(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Teléfono</label>
              <input
                type="tel"
                disabled={!isAdmin}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Correo de contacto</label>
              <input
                type="email"
                disabled={!isAdmin}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Dirección</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="input-field"
              />
            </div>
            {!easyMode || showAdvanced ? (
              <>
                <div>
                  <label className="label-field">Moneda (código ISO)</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    placeholder="USD, MXN, NIO, EUR..."
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Zona horaria</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="input-field"
                  />
                </div>
              </>
            ) : null}
          </div>
        </section>

        {/* Class & Balance Policies */}
        <section className="card p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Duración, alertas y política de cancelación
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="label-field">Duración estándar (min)</label>
              <input
                type="number"
                min={15}
                max={360}
                disabled={!isAdmin}
                value={defaultDuration}
                onChange={(e) => setDefaultDuration(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Alerta saldo bajo (min)</label>
              <input
                type="number"
                min={0}
                disabled={!isAdmin}
                value={lowBalance}
                onChange={(e) => setLowBalance(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Aviso vencimiento (días)</label>
              <input
                type="number"
                min={1}
                max={90}
                disabled={!isAdmin}
                value={expiringDays}
                onChange={(e) => setExpiringDays(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Anticipación cancelación (hrs)</label>
              <input
                type="number"
                min={0}
                disabled={!isAdmin}
                value={cancelNoticeHours}
                onChange={(e) => setCancelNoticeHours(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          {!easyMode || showAdvanced ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="label-field">Cancelación fuera de plazo</label>
              <select
                disabled={!isAdmin}
                value={lateCancelAction}
                onChange={(e) =>
                  setLateCancelAction(
                    e.target.value as "consume_credit" | "keep_credit"
                  )
                }
                className="input-field"
              >
                <option value="consume_credit">Consume el crédito de clase</option>
                <option value="keep_credit">Conserva el crédito (sin penalización)</option>
              </select>
            </div>
            <div>
              <label className="label-field">Ausencia / No presentación</label>
              <select
                disabled={!isAdmin}
                value={noShowAction}
                onChange={(e) =>
                  setNoShowAction(
                    e.target.value as "consume_credit" | "keep_credit"
                  )
                }
                className="input-field"
              >
                <option value="consume_credit">Consume el crédito de clase</option>
                <option value="keep_credit">Conserva el crédito (sin penalización)</option>
              </select>
            </div>
            <div>
              <label className="label-field">Modo predeterminado de tiempo</label>
              <select
                disabled={!isAdmin}
                value={attendanceTimeMode}
                onChange={(e) =>
                  setAttendanceTimeMode(
                    e.target.value as "scheduled_duration" | "actual_minutes"
                  )
                }
                className="input-field"
              >
                <option value="scheduled_duration">Duración programada de la clase</option>
                <option value="actual_minutes">Tiempo real asistido (minutos)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={allowNegative}
                onChange={(e) => setAllowNegative(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              <span className="text-xs font-medium text-slate-800">
                Permitir saldo negativo
              </span>
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={enableWaitlist}
                onChange={(e) => setEnableWaitlist(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              <span className="text-xs font-medium text-slate-800">
                Activar lista de espera en clases llenas
              </span>
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={enforceLevel}
                onChange={(e) => setEnforceLevel(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              <span className="text-xs font-medium text-slate-800">
                Exigir nivel compatible al reservar en portal
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-field">
                Métodos de pago disponibles (separados por coma)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={methodsText}
                onChange={(e) => setMethodsText(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-field">Notas de política de cancelación</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={policyNotes}
                onChange={(e) => setPolicyNotes(e.target.value)}
                className="input-field"
              />
            </div>
          </div>
            </>
          ) : null}
        </section>

        {easyMode ? (
          <div className="card p-4 bg-slate-50 border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-slate-700">
              <SlidersHorizontal className="h-5 w-5 text-sky-700 shrink-0" />
              <div>
                <p className="font-bold text-slate-900">
                  Configuración avanzada (técnica)
                </p>
                <p className="text-xs text-slate-600">
                  Zona horaria, moneda, reglas de porcentajes, niveles y datos de prueba.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="btn-secondary shrink-0"
            >
              {showAdvanced ? (
                <>
                  <ChevronUp className="h-4 w-4" /> Ocultar opciones técnicas
                </>
              ) : (
                <>
                  <ChevronDown className="h-4 w-4" /> Mostrar opciones técnicas
                </>
              )}
            </button>
          </div>
        ) : null}

        {!easyMode || showAdvanced ? (
          <>
        {/* Attendance Deduction Rules */}
        <section className="card p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Reglas de consumo por estado de asistencia
            </h2>
            <p className="text-xs text-slate-500">
              Estas reglas se ejecutan directamente en la función transaccional de Supabase al pasar lista.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 text-left">Código</th>
                  <th className="px-3 py-2.5 text-left">Etiqueta visible</th>
                  <th className="px-3 py-2.5 text-center">¿Descuenta saldo?</th>
                  <th className="px-3 py-2.5 text-left">% de duración clase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {STATUS_KEYS.map((key) => {
                  const r = rules[key];
                  return (
                    <tr key={key}>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-500">
                        {key}
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={r.label}
                          onChange={(e) =>
                            updateRule(key, { label: e.target.value })
                          }
                          className="input-field py-1.5 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={r.deduct}
                          onChange={(e) =>
                            updateRule(key, {
                              deduct: e.target.checked,
                              percent: e.target.checked
                                ? r.percent || 100
                                : 0,
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-sky-600"
                        />
                      </td>
                      <td className="px-3 py-2.5 w-36">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          disabled={!isAdmin || !r.deduct}
                          value={r.percent}
                          onChange={(e) =>
                            updateRule(key, {
                              percent: Number(e.target.value),
                            })
                          }
                          className="input-field py-1.5 text-xs"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Swimming Levels */}
        <section className="card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Niveles de natación
              </h2>
              <p className="text-xs text-slate-500">
                Utilizados para clasificar alumnos y clases.
              </p>
            </div>
            {isAdmin ? (
              <button
                type="button"
                onClick={addLevel}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar nivel
              </button>
            ) : null}
          </div>

          <div className="space-y-3">
            {levels.map((lvl, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl border border-slate-200 p-3 bg-slate-50/50"
              >
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={lvl.code}
                    onChange={(e) =>
                      updateLevel(idx, {
                        code: e.target.value.toLowerCase().replace(/\s+/g, "_"),
                      })
                    }
                    placeholder="código"
                    className="input-field py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={lvl.name}
                    onChange={(e) => updateLevel(idx, { name: e.target.value })}
                    placeholder="Nombre"
                    className="input-field py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={lvl.description}
                    onChange={(e) =>
                      updateLevel(idx, { description: e.target.value })
                    }
                    placeholder="Descripción"
                    className="input-field py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                  <input
                    type="color"
                    disabled={!isAdmin}
                    value={lvl.color}
                    onChange={(e) => updateLevel(idx, { color: e.target.value })}
                    className="h-8 w-10 rounded border border-slate-300 cursor-pointer"
                  />
                  {isAdmin && levels.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeLevel(idx)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label="Eliminar nivel"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
          </>
        ) : null}

        {isAdmin ? (
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="btn-primary px-6">
              <Save className="h-4 w-4" />
              {saving ? "Guardando configuración..." : "Guardar configuración"}
            </button>
          </div>
        ) : null}
      </form>

      {/* Isolated Demo Data Controls */}
      {isAdmin && (!easyMode || showAdvanced) ? (
        <section
          id="demo"
          className="card p-6 border-amber-200 bg-amber-50/40 space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Datos de demostración aislados
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed mt-1">
                Puedes cargar un conjunto de prueba completo (instructores, alumnos con responsables, paquetes, clases de hoy, asistencias y pagos) marcados con la bandera{" "}
                <code>is_demo = true</code> y etiqueta <strong>[DEMO]</strong>. Al limpiarlos, tus registros reales permanecen 100% intactos.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={demoBusy || hasDemoData}
              className="btn-primary"
            >
              <Sparkles className="h-4 w-4" />
              {hasDemoData
                ? "Datos de demostración ya cargados"
                : demoBusy
                  ? "Cargando..."
                  : "Cargar datos de demostración"}
            </button>
            {hasDemoData ? (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                disabled={demoBusy}
                className="btn-danger"
              >
                <Trash2 className="h-4 w-4" /> Limpiar datos de demostración
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <ConfirmModal
        open={confirmClearOpen}
        title="Eliminar datos de demostración"
        description="Se borrarán únicamente los registros marcados como prueba (is_demo = true). Ningún dato real creado por tu equipo se verá afectado."
        confirmLabel="Sí, limpiar datos demo"
        loading={demoBusy}
        onConfirm={handleClearDemo}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
