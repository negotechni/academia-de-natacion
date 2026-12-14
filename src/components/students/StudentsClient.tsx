"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Eye,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserMinus,
  Users,
} from "lucide-react";
import { toggleStudentStatusAction } from "@/actions/students";
import {
  formatDate,
  formatMinutes,
  getLevelInfo,
  STUDENT_STATUS_LABELS,
} from "@/lib/format";
import type { Student, SwimmingLevel, UserRole } from "@/lib/types";
import { DemoBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { StudentFormModal } from "./StudentFormModal";

export function StudentsClient({
  students,
  levels,
  lowBalanceThreshold,
  role,
}: {
  students: Student[];
  levels: SwimmingLevel[];
  lowBalanceThreshold: number;
  role: UserRole;
}) {
  const router = useRouter();
  const canEdit = role === "admin" || role === "reception";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [lowOnly, setLowOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Student | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (levelFilter !== "all" && s.level_code !== levelFilter) return false;
      if (lowOnly && s.balance_minutes > lowBalanceThreshold) return false;
      if (q) {
        const guardianNames = (s.guardians ?? [])
          .map((g) => `${g.full_name} ${g.phone}`)
          .join(" ")
          .toLowerCase();
        const hay = `${s.full_name} ${s.email ?? ""} ${s.phone ?? ""} ${guardianNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, search, statusFilter, levelFilter, lowOnly, lowBalanceThreshold]);

  async function handleConfirmToggle() {
    if (!confirmTarget) return;
    setConfirmLoading(true);
    const nextStatus =
      confirmTarget.status === "inactive" ? "active" : "inactive";
    const res = await toggleStudentStatusAction(confirmTarget.id, nextStatus);
    setConfirmLoading(false);
    setConfirmTarget(null);
    if (res.ok) {
      setFeedback({ type: "success", text: res.message ?? "Actualizado." });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "No se pudo actualizar." });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Alumnos y Responsables
          </h1>
          <p className="text-sm text-slate-500">
            Directorio de alumnos, responsables de menores, niveles y saldo disponible.
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            onClick={() => {
              setEditingStudent(null);
              setModalOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" /> Nuevo alumno
          </button>
        ) : null}
      </div>

      {feedback ? (
        <ToastBanner
          type={feedback.type}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Filters */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar alumno, teléfono o responsable..."
            className="input-field pl-10"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field"
          aria-label="Filtrar por estado"
        >
          <option value="all">Todos los estados</option>
          <option value="active">Activos</option>
          <option value="paused">En pausa</option>
          <option value="inactive">Inactivos</option>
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

        <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-700 cursor-pointer select-none bg-slate-50/70">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={(e) => setLowOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-sky-600"
          />
          Solo saldo bajo (≤ {formatMinutes(lowBalanceThreshold)})
        </label>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No se encontraron alumnos"
          description={
            students.length === 0
              ? "Todavía no hay alumnos registrados en la academia."
              : "Prueba ajustando los filtros de búsqueda."
          }
          action={
            canEdit && students.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setEditingStudent(null);
                  setModalOpen(true);
                }}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" /> Registrar primer alumno
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Alumno</th>
                  <th className="px-4 py-3 text-left">Contacto / Responsable</th>
                  <th className="px-4 py-3 text-left">Nivel</th>
                  <th className="px-4 py-3 text-left">Saldo</th>
                  <th className="px-4 py-3 text-left">Estado</th>
                  <th className="px-4 py-3 text-left">Inscripción</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((st) => {
                  const level = getLevelInfo(levels, st.level_code);
                  const primaryGuardian =
                    st.guardians?.find((g) => g.is_primary) ?? st.guardians?.[0];
                  const isLow =
                    st.status === "active" &&
                    st.balance_minutes <= lowBalanceThreshold;
                  return (
                    <tr key={st.id} className="hover:bg-slate-50/70 transition">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/alumnos/${st.id}`}
                            className="font-semibold text-slate-900 hover:text-sky-700"
                          >
                            {st.full_name}
                          </Link>
                          {st.is_minor ? (
                            <StatusBadge tone="purple">Menor</StatusBadge>
                          ) : null}
                          {st.is_demo ? <DemoBadge /> : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {st.is_minor && primaryGuardian ? (
                          <div>
                            <p className="font-semibold text-slate-800">
                              {primaryGuardian.full_name} ({primaryGuardian.relationship})
                            </p>
                            <p>{primaryGuardian.phone}</p>
                          </div>
                        ) : (
                          <div>
                            <p>{st.phone || "Sin teléfono"}</p>
                            <p className="text-slate-400">{st.email || "—"}</p>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: level.color }}
                        >
                          {level.name}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-bold ${
                              st.balance_minutes <= 0
                                ? "text-rose-600"
                                : isLow
                                  ? "text-amber-700"
                                  : "text-slate-900"
                            }`}
                          >
                            {formatMinutes(st.balance_minutes)}
                          </span>
                          {isLow ? (
                            <AlertTriangle
                              className="h-3.5 w-3.5 text-amber-500"
                              aria-label="Saldo bajo"
                            />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          tone={
                            st.status === "active"
                              ? "emerald"
                              : st.status === "paused"
                                ? "amber"
                                : "neutral"
                          }
                        >
                          {STUDENT_STATUS_LABELS[st.status]}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500">
                        {formatDate(st.enrolled_at)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/alumnos/${st.id}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-sky-700"
                            title="Ver ficha e historial"
                          >
                            <Eye className="h-4 w-4" />
                          </Link>
                          {canEdit ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStudent(st);
                                  setModalOpen(true);
                                }}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-sky-700 cursor-pointer"
                                title="Editar alumno"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmTarget(st)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600 cursor-pointer"
                                title={
                                  st.status === "inactive"
                                    ? "Reactivar alumno"
                                    : "Desactivar alumno"
                                }
                              >
                                {st.status === "inactive" ? (
                                  <UserCheck className="h-4 w-4 text-emerald-600" />
                                ) : (
                                  <UserMinus className="h-4 w-4" />
                                )}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen ? (
        <StudentFormModal
          key={editingStudent?.id ?? "new"}
          open={modalOpen}
          student={editingStudent}
          levels={levels}
          onClose={() => setModalOpen(false)}
          onSaved={(msg) => {
            setModalOpen(false);
            setFeedback({ type: "success", text: msg });
            router.refresh();
          }}
        />
      ) : null}

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.status === "inactive"
            ? "Reactivar alumno"
            : "Desactivar alumno"
        }
        description={
          confirmTarget?.status === "inactive"
            ? `¿Deseas volver a activar a ${confirmTarget.full_name}? Podrá inscribirse en clases nuevamente.`
            : `¿Deseas desactivar a ${confirmTarget?.full_name}? Se conservará íntegro todo su historial de asistencias, paquetes, movimientos de saldo y pagos.`
        }
        confirmLabel={
          confirmTarget?.status === "inactive" ? "Reactivar" : "Desactivar"
        }
        variant={confirmTarget?.status === "inactive" ? "primary" : "danger"}
        loading={confirmLoading}
        onConfirm={handleConfirmToggle}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
