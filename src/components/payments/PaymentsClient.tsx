"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreditCard, Plus, X } from "lucide-react";
import {
  savePaymentAction,
  updatePaymentStatusAction,
} from "@/actions/payments";
import { useViewMode } from "@/components/ui/ViewModeProvider";
import {
  formatCurrency,
  formatDate,
  PAYMENT_STATUS_LABELS,
  todayISO,
} from "@/lib/format";
import type {
  PaymentRecord,
  PaymentStatus,
  Student,
  StudentPackage,
} from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ToastBanner } from "@/components/ui/ToastBanner";

export function PaymentsClient({
  payments,
  students,
  studentPackages,
  currency,
  paymentMethods,
}: {
  payments: PaymentRecord[];
  students: Pick<Student, "id" | "full_name">[];
  studentPackages: Pick<
    StudentPackage,
    "id" | "student_id" | "package_name" | "price"
  >[];
  currency: string;
  paymentMethods: string[];
}) {
  const router = useRouter();
  const { easyMode } = useViewMode();
  const [statusFilter, setStatusFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Form
  const [studentId, setStudentId] = useState(students[0]?.id ?? "");
  const [studentPkgId, setStudentPkgId] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [method, setMethod] = useState(paymentMethods[0] ?? "Efectivo");
  const [status, setStatus] = useState<PaymentStatus>("paid");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (methodFilter !== "all" && p.payment_method !== methodFilter)
        return false;
      return true;
    });
  }, [payments, statusFilter, methodFilter]);

  const totals = useMemo(() => {
    let paid = 0;
    let pending = 0;
    filtered.forEach((p) => {
      if (p.status === "paid") paid += Number(p.amount);
      if (p.status === "pending") pending += Number(p.amount);
    });
    return { paid, pending };
  }, [filtered]);

  const studentPkgsForSelected = studentPackages.filter(
    (sp) => sp.student_id === studentId
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const res = await savePaymentAction({
      student_id: studentId,
      student_package_id: studentPkgId,
      amount: Number(amount),
      payment_date: paymentDate,
      payment_method: method,
      status,
      reference,
      notes,
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo registrar." });
      return;
    }
    setModalOpen(false);
    setAmount("");
    setReference("");
    setNotes("");
    setStudentPkgId("");
    setFeedback({ type: "success", text: res.message ?? "Pago registrado." });
    router.refresh();
  }

  async function handleQuickStatus(id: string, nextStatus: PaymentStatus) {
    setFeedback(null);
    const res = await updatePaymentStatusAction(id, nextStatus);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Actualizado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Error al actualizar." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Registro Manual de Pagos
          </h1>
          <p className="text-sm text-slate-500">
            Control de ingresos manuales asociados a alumnos y paquetes (sin pasarela de cobro en línea).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" /> Registrar pago
        </button>
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Total pagado (filtro actual)
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {formatCurrency(totals.paid, currency)}
          </p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Total pendiente
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-700">
            {formatCurrency(totals.pending, currency)}
          </p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Movimientos listados
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {filtered.length}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field"
        >
          <option value="all">Todos los estados</option>
          <option value="paid">Pagado</option>
          <option value="pending">Pendiente</option>
          <option value="failed">Fallido</option>
          <option value="cancelled">Cancelado</option>
          <option value="refunded">Reembolsado</option>
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="input-field"
        >
          <option value="all">Todos los métodos</option>
          {paymentMethods.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="Sin pagos registrados"
          description="Registra pagos manualmente aquí o al asignar un paquete a un alumno."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" /> Registrar primer pago
            </button>
          }
        />
      ) : easyMode ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => (
            <div key={p.id} className="card p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      href={`/alumnos/${p.student_id}`}
                      className="text-lg font-extrabold text-slate-900 hover:text-sky-700"
                    >
                      {p.student?.full_name ?? "Alumno"}
                    </Link>
                    {p.is_demo ? <DemoBadge /> : null}
                  </div>
                  <p className="text-sm text-slate-600 mt-0.5">
                    {p.student_package?.package_name || "Pago general"}
                  </p>
                </div>
                <p className="text-xl font-extrabold text-emerald-700 shrink-0">
                  {formatCurrency(p.amount, p.currency)}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 flex flex-wrap justify-between gap-2">
                <span>
                  <strong>Fecha:</strong> {formatDate(p.payment_date)}
                </span>
                <span>
                  <strong>Método:</strong> {p.payment_method}
                </span>
                {p.reference ? (
                  <span className="w-full text-slate-500">
                    Ref: {p.reference}
                  </span>
                ) : null}
                {p.notes ? (
                  <span className="w-full text-slate-500">{p.notes}</span>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-sm font-bold text-slate-700">Estado:</span>
                <select
                  value={p.status}
                  onChange={(e) =>
                    handleQuickStatus(p.id, e.target.value as PaymentStatus)
                  }
                  aria-label={`Estado pago ${p.id}`}
                  className="input-field max-w-[210px] font-bold"
                >
                  {(
                    Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {PAYMENT_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Fecha</th>
                  <th className="px-4 py-3 text-left">Alumno</th>
                  <th className="px-4 py-3 text-left">Paquete / Notas</th>
                  <th className="px-4 py-3 text-left">Método / Ref.</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDate(p.payment_date)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/alumnos/${p.student_id}`}
                          className="hover:text-sky-700"
                        >
                          {p.student?.full_name ?? "Alumno"}
                        </Link>
                        {p.is_demo ? <DemoBadge /> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p className="font-medium text-slate-800">
                        {p.student_package?.package_name || "Pago general"}
                      </p>
                      {p.notes ? <p className="text-slate-400">{p.notes}</p> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{p.payment_method}</p>
                      {p.reference ? (
                        <p className="text-slate-400">Ref: {p.reference}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                      {formatCurrency(p.amount, p.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={p.status}
                        onChange={(e) =>
                          handleQuickStatus(p.id, e.target.value as PaymentStatus)
                        }
                        aria-label={`Estado pago ${p.id}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold"
                      >
                        {(
                          Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]
                        ).map((st) => (
                          <option key={st} value={st}>
                            {PAYMENT_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                      <span className="sr-only">
                        <StatusBadge>{PAYMENT_STATUS_LABELS[p.status]}</StatusBadge>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                Registrar pago manual
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="label-field">Alumno *</label>
                <select
                  required
                  value={studentId}
                  onChange={(e) => {
                    setStudentId(e.target.value);
                    setStudentPkgId("");
                  }}
                  className="input-field"
                >
                  <option value="">Selecciona un alumno...</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-field">
                  Paquete asociado (opcional)
                </label>
                <select
                  value={studentPkgId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setStudentPkgId(id);
                    const pkg = studentPkgsForSelected.find((p) => p.id === id);
                    if (pkg?.price != null && !amount) {
                      setAmount(String(pkg.price));
                    }
                  }}
                  className="input-field"
                >
                  <option value="">Sin paquete asociado</option>
                  {studentPkgsForSelected.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.package_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Monto ({currency}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Método *</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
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
                  <label className="label-field">Estado *</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as PaymentStatus)}
                    className="input-field"
                  >
                    <option value="paid">Pagado</option>
                    <option value="pending">Pendiente</option>
                    <option value="cancelled">Cancelado</option>
                    <option value="refunded">Reembolsado</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label-field">Referencia (opcional)</label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Nº comprobante, recibo o transferencia"
                  className="input-field"
                />
              </div>

              <div>
                <label className="label-field">Notas</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? "Guardando..." : "Guardar pago"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
