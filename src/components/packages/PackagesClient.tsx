"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Gift,
  History,
  Package as PackageIcon,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  adjustBalanceAction,
  assignPackageAction,
  processExpiredPackagesAction,
  savePackageAction,
} from "@/actions/packages";
import {
  addDaysISO,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatMinutesSigned,
  MOVEMENT_TYPE_LABELS,
  todayISO,
} from "@/lib/format";
import type {
  BalanceMovement,
  PackageItem,
  Student,
  StudentPackage,
} from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";

type TabId = "asignar" | "catalogo" | "activos" | "historial";

export function PackagesClient({
  packages,
  students,
  studentPackages,
  movements,
  currency,
  paymentMethods,
  lowBalanceThreshold,
  initialStudentId,
}: {
  packages: PackageItem[];
  students: Pick<Student, "id" | "full_name" | "status" | "balance_minutes" | "is_demo">[];
  studentPackages: StudentPackage[];
  movements: BalanceMovement[];
  currency: string;
  paymentMethods: string[];
  lowBalanceThreshold: number;
  initialStudentId?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>(initialStudentId ? "asignar" : "asignar");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Catalog modal state
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<PackageItem | null>(null);
  const [pkgName, setPkgName] = useState("");
  const [pkgDesc, setPkgDesc] = useState("");
  const [pkgMinutes, setPkgMinutes] = useState("480");
  const [pkgPrice, setPkgPrice] = useState("");
  const [pkgValidity, setPkgValidity] = useState("30");
  const [pkgActive, setPkgActive] = useState(true);
  const [pkgSaving, setPkgSaving] = useState(false);

  // Assign form state
  const activeStudents = useMemo(
    () => students.filter((s) => s.status !== "inactive"),
    [students]
  );
  const activePackages = useMemo(
    () => packages.filter((p) => p.is_active),
    [packages]
  );
  const [assignStudentId, setAssignStudentId] = useState(
    initialStudentId || activeStudents[0]?.id || ""
  );
  const [assignPackageId, setAssignPackageId] = useState(
    activePackages[0]?.id || ""
  );
  const [assignExpiresAt, setAssignExpiresAt] = useState(() => {
    const first = activePackages[0];
    return first?.validity_days ? addDaysISO(todayISO(), first.validity_days) : "";
  });
  const [assignCustomPrice, setAssignCustomPrice] = useState("");
  const [assignNotes, setAssignNotes] = useState("");
  const [recordPayment, setRecordPayment] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState(
    paymentMethods[0] ?? "Efectivo"
  );
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "pending">("paid");
  const [assignSaving, setAssignSaving] = useState(false);

  // Manual Adjustment form state
  const [adjStudentId, setAdjStudentId] = useState(
    initialStudentId || students[0]?.id || ""
  );
  const [adjType, setAdjType] = useState<"adjustment" | "refund" | "expiration">(
    "adjustment"
  );
  const [adjDelta, setAdjDelta] = useState("60");
  const [adjReason, setAdjReason] = useState("");
  const [adjSaving, setAdjSaving] = useState(false);

  // History filters
  const [histStudent, setHistStudent] = useState("all");
  const [histType, setHistType] = useState("all");
  const [processingExp, setProcessingExp] = useState(false);

  const selectedAssignPkg = packages.find((p) => p.id === assignPackageId);

  function openNewPackage() {
    setEditingPkg(null);
    setPkgName("");
    setPkgDesc("");
    setPkgMinutes("480");
    setPkgPrice("");
    setPkgValidity("30");
    setPkgActive(true);
    setPkgModalOpen(true);
  }

  function openEditPackage(p: PackageItem) {
    setEditingPkg(p);
    setPkgName(p.name);
    setPkgDesc(p.description ?? "");
    setPkgMinutes(String(p.total_minutes));
    setPkgPrice(p.price !== null ? String(p.price) : "");
    setPkgValidity(p.validity_days !== null ? String(p.validity_days) : "");
    setPkgActive(p.is_active);
    setPkgModalOpen(true);
  }

  async function handleSavePackage(e: React.FormEvent) {
    e.preventDefault();
    setPkgSaving(true);
    setFeedback(null);
    const res = await savePackageAction({
      id: editingPkg?.id,
      name: pkgName,
      description: pkgDesc,
      total_minutes: Number(pkgMinutes),
      price: pkgPrice === "" ? null : Number(pkgPrice),
      validity_days: pkgValidity === "" ? null : Number(pkgValidity),
      is_active: pkgActive,
    });
    setPkgSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Error al guardar." });
      return;
    }
    setPkgModalOpen(false);
    setFeedback({ type: "success", text: res.message ?? "Paquete guardado." });
    router.refresh();
  }

  function handleSelectAssignPkg(id: string) {
    setAssignPackageId(id);
    const pkg = packages.find((p) => p.id === id);
    if (pkg?.validity_days) {
      setAssignExpiresAt(addDaysISO(todayISO(), pkg.validity_days));
    } else {
      setAssignExpiresAt("");
    }
    setAssignCustomPrice("");
  }

  async function handleAssignSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAssignSaving(true);
    setFeedback(null);
    const res = await assignPackageAction({
      student_id: assignStudentId,
      package_id: assignPackageId,
      expires_at: assignExpiresAt,
      custom_price: assignCustomPrice === "" ? null : Number(assignCustomPrice),
      notes: assignNotes,
      record_payment: recordPayment,
      payment_method: paymentMethod,
      payment_reference: paymentReference,
      payment_status: paymentStatus,
    });
    setAssignSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo asignar." });
      return;
    }
    setAssignNotes("");
    setPaymentReference("");
    setFeedback({ type: "success", text: res.message ?? "Paquete asignado." });
    router.refresh();
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAdjSaving(true);
    setFeedback(null);
    const res = await adjustBalanceAction({
      student_id: adjStudentId,
      delta_minutes: Number(adjDelta),
      movement_type: adjType,
      reason: adjReason,
    });
    setAdjSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Error en el ajuste." });
      return;
    }
    setAdjReason("");
    setFeedback({ type: "success", text: res.message ?? "Ajuste registrado." });
    router.refresh();
  }

  async function handleProcessExpired() {
    setProcessingExp(true);
    setFeedback(null);
    const res = await processExpiredPackagesAction();
    setProcessingExp(false);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Completado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al procesar." });
    }
  }

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      if (histStudent !== "all" && m.student_id !== histStudent) return false;
      if (histType !== "all" && m.movement_type !== histType) return false;
      return true;
    });
  }, [movements, histStudent, histType]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Paquetes y Saldo de Clases
          </h1>
          <p className="text-sm text-slate-500">
            Catálogo de paquetes, asignaciones, ajustes auditados e historial inmutable de saldo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleProcessExpired}
            disabled={processingExp}
            className="btn-secondary"
          >
            <RefreshCw
              className={`h-4 w-4 ${processingExp ? "animate-spin" : ""}`}
            />
            Procesar vencidos
          </button>
          <button type="button" onClick={openNewPackage} className="btn-primary">
            <Plus className="h-4 w-4" /> Nuevo paquete
          </button>
        </div>
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "asignar", label: "Asignar y Ajustar", icon: Gift },
          { id: "catalogo", label: `Catálogo (${packages.length})`, icon: PackageIcon },
          { id: "activos", label: `Paquetes Asignados (${studentPackages.length})`, icon: SlidersHorizontal },
          { id: "historial", label: "Historial de Movimientos", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as TabId)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                active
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

      {/* TAB 1: Assign Package & Manual Balance Adjustment */}
      {tab === "asignar" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleAssignSubmit} className="card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Gift className="h-5 w-5 text-sky-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Asignar paquete a un alumno
                </h2>
                <p className="text-xs text-slate-500">
                  Suma los minutos al saldo y registra automáticamente el movimiento en el historial.
                </p>
              </div>
            </div>

            {activePackages.length === 0 ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
                Primero crea al menos un paquete activo en el catálogo.
              </div>
            ) : (
              <>
                <div>
                  <label className="label-field">Alumno *</label>
                  <select
                    required
                    value={assignStudentId}
                    onChange={(e) => setAssignStudentId(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Selecciona un alumno...</option>
                    {activeStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} (Saldo actual: {formatMinutes(s.balance_minutes)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-field">Paquete *</label>
                  <select
                    required
                    value={assignPackageId}
                    onChange={(e) => handleSelectAssignPkg(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Selecciona un paquete...</option>
                    {activePackages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatMinutes(p.total_minutes)}
                        {p.price !== null
                          ? ` (${formatCurrency(p.price, currency)})`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label-field">
                      Fecha de vencimiento (opcional)
                    </label>
                    <input
                      type="date"
                      value={assignExpiresAt}
                      onChange={(e) => setAssignExpiresAt(e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="label-field">
                      Precio personalizado ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={assignCustomPrice}
                      onChange={(e) => setAssignCustomPrice(e.target.value)}
                      placeholder={
                        selectedAssignPkg?.price != null
                          ? String(selectedAssignPkg.price)
                          : "Opcional"
                      }
                      className="input-field"
                    />
                  </div>
                </div>

                <div>
                  <label className="label-field">Notas de asignación</label>
                  <input
                    type="text"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Ej. Renovación mensual, descuento hermano..."
                    className="input-field"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={recordPayment}
                      onChange={(e) => setRecordPayment(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600"
                    />
                    <span className="text-sm font-semibold text-slate-800">
                      Registrar pago manual asociado a este paquete
                    </span>
                  </label>

                  {recordPayment ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div>
                        <label className="label-field">Método</label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="input-field"
                        >
                          {paymentMethods.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label-field">Estado</label>
                        <select
                          value={paymentStatus}
                          onChange={(e) =>
                            setPaymentStatus(e.target.value as "paid" | "pending")
                          }
                          className="input-field"
                        >
                          <option value="paid">Pagado</option>
                          <option value="pending">Pendiente</option>
                        </select>
                      </div>
                      <div>
                        <label className="label-field">Referencia</label>
                        <input
                          type="text"
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="# Recibo / Transf."
                          className="input-field"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={assignSaving || !assignStudentId || !assignPackageId}
                  className="btn-primary w-full"
                >
                  {assignSaving ? "Asignando..." : "Confirmar asignación"}
                </button>
              </>
            )}
          </form>

          {/* Manual Adjustment Form */}
          <form onSubmit={handleAdjustSubmit} className="card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-5 w-5 text-indigo-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Ajuste, devolución o vencimiento manual
                </h2>
                <p className="text-xs text-slate-500">
                  Registra un movimiento explícito sin alterar ni borrar registros históricos.
                </p>
              </div>
            </div>

            <div>
              <label className="label-field">Alumno *</label>
              <select
                required
                value={adjStudentId}
                onChange={(e) => setAdjStudentId(e.target.value)}
                className="input-field"
              >
                <option value="">Selecciona un alumno...</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} (Saldo: {formatMinutes(s.balance_minutes)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-field">Tipo de movimiento *</label>
                <select
                  value={adjType}
                  onChange={(e) =>
                    setAdjType(
                      e.target.value as "adjustment" | "refund" | "expiration"
                    )
                  }
                  className="input-field"
                >
                  <option value="adjustment">Ajuste manual (+ o -)</option>
                  <option value="refund">Devolución (+ minutos)</option>
                  <option value="expiration">Vencimiento manual (- minutos)</option>
                </select>
              </div>

              <div>
                <label className="label-field">
                  Minutos (+ suma / - descuenta) *
                </label>
                <input
                  type="number"
                  required
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(e.target.value)}
                  placeholder="Ej. 60 o -60"
                  className="input-field"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Equivale a:{" "}
                  <strong>
                    {formatMinutesSigned(Number(adjDelta) || 0)}
                  </strong>
                </p>
              </div>
            </div>

            <div>
              <label className="label-field">Motivo obligatorio *</label>
              <textarea
                rows={3}
                required
                minLength={3}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Explica la razón del ajuste (ej. Reposición por lluvia, cortesía, corrección administrativa)..."
                className="input-field"
              />
            </div>

            <button
              type="submit"
              disabled={adjSaving || !adjStudentId}
              className="btn-secondary w-full border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            >
              {adjSaving ? "Registrando..." : "Registrar movimiento en historial"}
            </button>
          </form>
        </div>
      ) : null}

      {/* TAB 2: Catalog */}
      {tab === "catalogo" ? (
        packages.length === 0 ? (
          <EmptyState
            icon={PackageIcon}
            title="Catálogo de paquetes vacío"
            description="Define paquetes de horas o minutos (por ejemplo, 4, 8 o 12 clases) para asignarlos a los alumnos."
            action={
              <button type="button" onClick={openNewPackage} className="btn-primary">
                <Plus className="h-4 w-4" /> Crear primer paquete
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {packages.map((p) => (
              <div
                key={p.id}
                className="card p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-slate-900">{p.name}</h3>
                      {p.is_demo ? <DemoBadge /> : null}
                    </div>
                    <StatusBadge tone={p.is_active ? "emerald" : "neutral"}>
                      {p.is_active ? "Activo" : "Inactivo"}
                    </StatusBadge>
                  </div>
                  {p.description ? (
                    <p className="mt-1.5 text-xs text-slate-600">
                      {p.description}
                    </p>
                  ) : null}

                  <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-sky-50 p-2.5">
                      <p className="text-slate-500">Duración incluida</p>
                      <p className="font-bold text-sky-900 text-sm mt-0.5">
                        {formatMinutes(p.total_minutes)}
                      </p>
                      <p className="text-[11px] text-sky-700">
                        ({p.total_minutes} min)
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5">
                      <p className="text-slate-500">Precio / Vigencia</p>
                      <p className="font-bold text-slate-900 text-sm mt-0.5">
                        {p.price !== null
                          ? formatCurrency(p.price, currency)
                          : "Sin precio"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {p.validity_days
                          ? `${p.validity_days} días`
                          : "Sin vencimiento"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => openEditPackage(p)}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* TAB 3: Assigned Packages */}
      {tab === "activos" ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Alumno</th>
                  <th className="px-4 py-3 text-left">Paquete</th>
                  <th className="px-4 py-3 text-left">Restante / Total</th>
                  <th className="px-4 py-3 text-left">Saldo total alumno</th>
                  <th className="px-4 py-3 text-left">Vencimiento</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {studentPackages.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Todavía no hay paquetes asignados a alumnos.
                    </td>
                  </tr>
                ) : (
                  studentPackages.map((sp) => {
                    const stBal = sp.student?.balance_minutes ?? 0;
                    const isLow = stBal <= lowBalanceThreshold;
                    return (
                      <tr key={sp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/alumnos/${sp.student_id}`}
                              className="hover:text-sky-700"
                            >
                              {sp.student?.full_name ?? "Alumno"}
                            </Link>
                            {sp.is_demo ? <DemoBadge /> : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {sp.package_name}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <strong>{formatMinutes(sp.remaining_minutes)}</strong> /{" "}
                          {formatMinutes(sp.total_minutes)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={
                              stBal <= 0 ? "rose" : isLow ? "amber" : "emerald"
                            }
                          >
                            {formatMinutes(stBal)}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {sp.expires_at ? formatDate(sp.expires_at) : "Sin vencimiento"}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={
                              sp.status === "active"
                                ? "emerald"
                                : sp.status === "pending_payment"
                                  ? "amber"
                                  : sp.status === "expired"
                                    ? "rose"
                                    : "neutral"
                            }
                          >
                            {sp.status === "active"
                              ? "Activo"
                              : sp.status === "pending_payment"
                                ? "Pendiente de pago"
                                : sp.status === "exhausted"
                                  ? "Agotado"
                                  : sp.status === "expired"
                                    ? "Vencido"
                                    : "Cancelado"}
                          </StatusBadge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB 4: Immutable Ledger */}
      {tab === "historial" ? (
        <div className="space-y-4">
          <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={histStudent}
              onChange={(e) => setHistStudent(e.target.value)}
              className="input-field"
              aria-label="Filtrar movimientos por alumno"
            >
              <option value="all">Todos los alumnos</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>

            <select
              value={histType}
              onChange={(e) => setHistType(e.target.value)}
              className="input-field"
              aria-label="Filtrar por tipo de movimiento"
            >
              <option value="all">Todos los tipos</option>
              <option value="purchase_assignment">Asignación / Compra</option>
              <option value="consumption">Consumo de clase</option>
              <option value="adjustment">Ajuste</option>
              <option value="refund">Devolución</option>
              <option value="expiration">Vencimiento</option>
            </select>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Fecha</th>
                    <th className="px-4 py-3 text-left">Alumno</th>
                    <th className="px-4 py-3 text-left">Tipo</th>
                    <th className="px-4 py-3 text-left">Cantidad</th>
                    <th className="px-4 py-3 text-left">Saldo posterior</th>
                    <th className="px-4 py-3 text-left">Motivo</th>
                    <th className="px-4 py-3 text-left">Registrado por</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No hay movimientos para los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(m.created_at)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          <Link
                            href={`/alumnos/${m.student_id}`}
                            className="hover:text-sky-700"
                          >
                            {m.student?.full_name ?? "Alumno"}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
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
                        </td>
                        <td
                          className={`px-4 py-3 font-bold whitespace-nowrap ${
                            m.delta_minutes > 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {formatMinutesSigned(m.delta_minutes)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {formatMinutes(m.balance_after_minutes)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                          {m.reason}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {m.recorder?.full_name || m.recorder?.email || "Sistema"}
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

      {/* Package Modal */}
      {pkgModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingPkg ? "Editar paquete" : "Nuevo paquete de clases"}
              </h2>
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSavePackage} className="space-y-4">
              <div>
                <label className="label-field">Nombre del paquete *</label>
                <input
                  type="text"
                  required
                  value={pkgName}
                  onChange={(e) => setPkgName(e.target.value)}
                  placeholder="Ej. Paquete Mensual 8 Clases"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-field">Descripción</label>
                <input
                  type="text"
                  value={pkgDesc}
                  onChange={(e) => setPkgDesc(e.target.value)}
                  placeholder="Opcional"
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-field">Total minutos *</label>
                  <input
                    type="number"
                    required
                    min={15}
                    step={15}
                    value={pkgMinutes}
                    onChange={(e) => setPkgMinutes(e.target.value)}
                    className="input-field"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    = {formatMinutes(Number(pkgMinutes) || 0)}
                  </p>
                </div>
                <div>
                  <label className="label-field">Precio ({currency})</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={pkgPrice}
                    onChange={(e) => setPkgPrice(e.target.value)}
                    placeholder="Opcional"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Vigencia (días)</label>
                  <input
                    type="number"
                    min={1}
                    value={pkgValidity}
                    onChange={(e) => setPkgValidity(e.target.value)}
                    placeholder="Sin límite"
                    className="input-field"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkgActive}
                  onChange={(e) => setPkgActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600"
                />
                <span className="text-sm font-medium text-slate-700">
                  Paquete activo (disponible para asignar)
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPkgModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={pkgSaving} className="btn-primary">
                  {pkgSaving ? "Guardando..." : "Guardar paquete"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
