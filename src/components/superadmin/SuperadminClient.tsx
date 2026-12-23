"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Ban,
  Building2,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  LogOut,
  MailPlus,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Waves,
  X,
} from "lucide-react";
import {
  superadminCreateAcademyAction,
  superadminDeleteEmptyAcademyAction,
  superadminInviteOrCreateUserAction,
  superadminRevokeInvitationAction,
  superadminRevokeSessionsAction,
  superadminSetAcademyStatusAction,
  superadminSetUserPlatformStatusAction,
  superadminUpdateAcademyAction,
  superadminUpsertMembershipAction,
} from "@/actions/superadmin";
import { createClient } from "@/lib/supabase/client";
import {
  downloadCsvFile,
  formatDate,
  formatDateTime,
  ROLE_LABELS,
} from "@/lib/format";
import type {
  Academy,
  AcademyInvitation,
  AcademyMembership,
  AcademyStats,
  AcademyStatus,
  MembershipStatus,
  PlatformAuditLog,
  PlatformUserStatus,
  Profile,
  UserRole,
} from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { PwaInstallButton } from "@/components/pwa/PwaInstallButton";
import { APP_NAME } from "@/lib/brand";

type SuperTab = "academies" | "users" | "invitations" | "audit";

type AuditActionModalState =
  | {
      kind: "academy_status";
      academy: Academy;
      nextStatus: AcademyStatus;
    }
  | {
      kind: "academy_delete";
      academy: Academy;
    }
  | {
      kind: "user_status";
      user: Profile;
      nextStatus: PlatformUserStatus;
    }
  | {
      kind: "revoke_sessions";
      user: Profile;
    }
  | {
      kind: "revoke_invitation";
      invitation: AcademyInvitation;
    };

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const ACTION_LABELS: Record<string, string> = {
  "academy.created": "Academia creada",
  "academy.updated": "Academia editada",
  "academy.suspended": "Academia suspendida",
  "academy.reactivated": "Academia reactivada",
  "academy.archived": "Academia archivada (baja lógica)",
  "academy.deleted_physically": "Academia vacía eliminada",
  "membership.created": "Membresía creada",
  "membership.updated": "Membresía actualizada",
  "membership.updated_by_academy_admin": "Membresía editada por admin",
  "invitation.created": "Invitación creada",
  "invitation.accepted": "Invitación aceptada",
  "invitation.revoked": "Invitación revocada",
  "user.suspended": "Usuario suspendido globalmente",
  "user.reactivated": "Usuario reactivado",
  "user.sessions_revoked": "Sesiones revocadas",
  "superadmin.provisioned": "Superadmin aprovisionado",
  "password.changed": "Cambio obligatorio de contraseña",
};

export function SuperadminClient({
  superadminProfile,
  hasAcademyWorkspace,
  adminApiConfigured,
  academies,
  statsByAcademy,
  profiles,
  memberships,
  invitations,
  auditLogs,
}: {
  superadminProfile: Profile;
  hasAcademyWorkspace: boolean;
  adminApiConfigured: boolean;
  academies: Academy[];
  statsByAcademy: Record<string, AcademyStats>;
  profiles: Profile[];
  memberships: AcademyMembership[];
  invitations: AcademyInvitation[];
  auditLogs: PlatformAuditLog[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<SuperTab>("academies");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  // Create / Edit Academy modal
  const [academyModalOpen, setAcademyModalOpen] = useState(false);
  const [editingAcademy, setEditingAcademy] = useState<Academy | null>(null);
  const [aName, setAName] = useState("");
  const [aSlug, setASlug] = useState("");
  const [aEmail, setAEmail] = useState("");
  const [aPhone, setAPhone] = useState("");
  const [aAddress, setAAddress] = useState("");
  const [aTimezone, setATimezone] = useState("America/Mexico_City");
  const [aCurrency, setACurrency] = useState("USD");
  const [aNotes, setANotes] = useState("");
  const [aInitAdminEmail, setAInitAdminEmail] = useState("");
  const [aInitAdminName, setAInitAdminName] = useState("");
  const [academySaving, setAcademySaving] = useState(false);

  // Assign/Edit Membership Modal
  const [memModalUser, setMemModalUser] = useState<Profile | null>(null);
  const [memAcademyId, setMemAcademyId] = useState(academies[0]?.id ?? "");
  const [memRole, setMemRole] = useState<UserRole>("admin");
  const [memStatus, setMemStatus] = useState<MembershipStatus>("active");
  const [memReason, setMemReason] = useState("");
  const [memSaving, setMemSaving] = useState(false);

  // Invite / Create User form
  const [invAcademyId, setInvAcademyId] = useState(
    academies.find((a) => a.status === "active")?.id ?? academies[0]?.id ?? ""
  );
  const [invEmail, setInvEmail] = useState("");
  const [invName, setInvName] = useState("");
  const [invRole, setInvRole] = useState<UserRole>("admin");
  const [invMode, setInvMode] = useState<"invite" | "temp_password">("invite");
  const [invTempPass, setInvTempPass] = useState("");
  const [invReason, setInvReason] = useState("");
  const [invSaving, setInvSaving] = useState(false);

  // Confirmed audited action modal
  const [actionModal, setActionModal] = useState<AuditActionModalState | null>(
    null
  );
  const [actionReason, setActionReason] = useState("");
  const [deleteConfirmSlug, setDeleteConfirmSlug] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  // Filters
  const [userSearch, setUserSearch] = useState("");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditAcademy, setAuditAcademy] = useState("all");

  const activeAcademiesCount = academies.filter(
    (a) => a.status === "active"
  ).length;
  const suspendedAcademiesCount = academies.filter(
    (a) => a.status === "suspended"
  ).length;
  const pendingInvitesCount = invitations.filter(
    (i) => i.status === "pending"
  ).length;
  const totalStudentsGlobal = Object.values(statsByAcademy).reduce(
    (sum, s) => sum + s.active_students,
    0
  );

  const membershipsByProfile = useMemo(() => {
    const map: Record<string, AcademyMembership[]> = {};
    memberships.forEach((m) => {
      if (!map[m.profile_id]) map[m.profile_id] = [];
      map[m.profile_id].push(m);
    });
    return map;
  }, [memberships]);

  const filteredProfiles = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      `${p.full_name} ${p.email}`.toLowerCase().includes(q)
    );
  }, [profiles, userSearch]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditAcademy !== "all" && l.academy_id !== auditAcademy) return false;
      if (q) {
        const hay = `${l.actor_email ?? ""} ${l.action} ${l.target_label ?? ""} ${l.reason ?? ""} ${l.academy?.name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditSearch, auditAcademy]);

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  function openNewAcademy() {
    setEditingAcademy(null);
    setAName("");
    setASlug("");
    setAEmail("");
    setAPhone("");
    setAAddress("");
    setATimezone("America/Mexico_City");
    setACurrency("USD");
    setANotes("");
    setAInitAdminEmail("");
    setAInitAdminName("");
    setAcademyModalOpen(true);
  }

  function openEditAcademy(a: Academy) {
    setEditingAcademy(a);
    setAName(a.name);
    setASlug(a.slug);
    setAEmail(a.contact_email ?? "");
    setAPhone(a.contact_phone ?? "");
    setAAddress(a.address ?? "");
    setATimezone(a.timezone);
    setACurrency(a.currency);
    setANotes(a.notes ?? "");
    setAcademyModalOpen(true);
  }

  async function handleSaveAcademy(e: React.FormEvent) {
    e.preventDefault();
    setAcademySaving(true);
    setFeedback(null);

    const res = editingAcademy
      ? await superadminUpdateAcademyAction({
          academy_id: editingAcademy.id,
          name: aName,
          contact_email: aEmail,
          contact_phone: aPhone,
          address: aAddress,
          timezone: aTimezone,
          currency: aCurrency,
          notes: aNotes,
        })
      : await superadminCreateAcademyAction({
          name: aName,
          slug: aSlug || slugify(aName),
          contact_email: aEmail,
          contact_phone: aPhone,
          address: aAddress,
          timezone: aTimezone,
          currency: aCurrency,
          notes: aNotes,
          initial_admin_email: aInitAdminEmail,
          initial_admin_name: aInitAdminName,
        });

    setAcademySaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo guardar." });
      return;
    }
    setAcademyModalOpen(false);
    setFeedback({ type: "success", text: res.message ?? "Guardado." });
    router.refresh();
  }

  async function handleConfirmAuditedAction(e: React.FormEvent) {
    e.preventDefault();
    if (!actionModal) return;

    if (
      actionModal.kind === "academy_delete" &&
      deleteConfirmSlug.trim() !== actionModal.academy.slug
    ) {
      setFeedback({
        type: "error",
        text: `Debes escribir exactamente "${actionModal.academy.slug}" para confirmar la eliminación definitiva.`,
      });
      return;
    }

    setActionBusy(true);
    setFeedback(null);

    let res: { ok: boolean; message?: string; error?: string };
    if (actionModal.kind === "academy_status") {
      res = await superadminSetAcademyStatusAction({
        academy_id: actionModal.academy.id,
        status: actionModal.nextStatus,
        reason: actionReason,
      });
    } else if (actionModal.kind === "academy_delete") {
      res = await superadminDeleteEmptyAcademyAction({
        academy_id: actionModal.academy.id,
        reason: actionReason,
      });
    } else if (actionModal.kind === "user_status") {
      res = await superadminSetUserPlatformStatusAction({
        profile_id: actionModal.user.id,
        platform_status: actionModal.nextStatus,
        reason: actionReason,
      });
    } else if (actionModal.kind === "revoke_sessions") {
      res = await superadminRevokeSessionsAction({
        profile_id: actionModal.user.id,
        reason: actionReason,
      });
    } else {
      res = await superadminRevokeInvitationAction({
        invitation_id: actionModal.invitation.id,
        reason: actionReason,
      });
    }

    setActionBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Acción rechazada." });
      return;
    }

    setActionModal(null);
    setActionReason("");
    setDeleteConfirmSlug("");
    setFeedback({ type: "success", text: res.message ?? "Acción completada." });
    router.refresh();
  }

  async function handleSaveMembership(e: React.FormEvent) {
    e.preventDefault();
    if (!memModalUser) return;
    setMemSaving(true);
    setFeedback(null);
    const res = await superadminUpsertMembershipAction({
      academy_id: memAcademyId,
      profile_id: memModalUser.id,
      role: memRole,
      status: memStatus,
      reason: memReason,
    });
    setMemSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "No se pudo guardar." });
      return;
    }
    setMemModalUser(null);
    setMemReason("");
    setFeedback({ type: "success", text: res.message ?? "Membresía guardada." });
    router.refresh();
  }

  async function handleInviteOrCreate(e: React.FormEvent) {
    e.preventDefault();
    setInvSaving(true);
    setFeedback(null);
    const res = await superadminInviteOrCreateUserAction({
      academy_id: invAcademyId,
      email: invEmail,
      full_name: invName,
      role: invRole,
      mode: invMode,
      temp_password: invMode === "temp_password" ? invTempPass : "",
      reason: invReason,
    });
    setInvSaving(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error ?? "Error al procesar." });
      return;
    }
    setInvEmail("");
    setInvName("");
    setInvTempPass("");
    setInvReason("");
    setFeedback({ type: "success", text: res.message ?? "Operación exitosa." });
    router.refresh();
  }

  function exportAuditCsv() {
    downloadCsvFile(
      "auditoria-superadmin.csv",
      ["Fecha", "Actor", "Acción", "Objetivo", "Academia", "Motivo", "Antes", "Después"],
      filteredAudit.map((l) => [
        l.created_at,
        l.actor_email ?? "Sistema",
        ACTION_LABELS[l.action] ?? l.action,
        l.target_label ?? l.target_id ?? "",
        l.academy?.name ?? "Global",
        l.reason ?? "",
        l.before_data ? JSON.stringify(l.before_data) : "",
        l.after_data ? JSON.stringify(l.after_data) : "",
      ])
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Global Superadmin Header */}
      <header className="bg-slate-950 text-white border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/30">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base tracking-tight">
                  {APP_NAME} · Consola Global
                </span>
                <span className="rounded-md bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200 ring-1 ring-amber-400/30">
                  SUPERADMIN
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {superadminProfile.email} · Control multi-academia, accesos y auditoría
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PwaInstallButton variant="header-dark" label="Instalar app" />
            {hasAcademyWorkspace ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
              >
                <Waves className="h-4 w-4 text-sky-300" /> Ir a mi academia
              </Link>
            ) : null}
            <Link
              href="/cambiar-contrasena"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 transition"
            >
              <KeyRound className="h-3.5 w-3.5" /> Contraseña
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              {signingOut ? "Saliendo..." : "Cerrar sesión"}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Global KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Academias activas
              </span>
              <Building2 className="h-5 w-5 text-sky-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {activeAcademiesCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {suspendedAcademiesCount} suspendida(s) · {academies.length} total
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Usuarios registrados
              </span>
              <Users className="h-5 w-5 text-indigo-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {profiles.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {profiles.filter((p) => p.platform_status === "suspended").length}{" "}
              suspendido(s) globalmente
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Invitaciones pendientes
              </span>
              <MailPlus className="h-5 w-5 text-amber-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {pendingInvitesCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {adminApiConfigured
                ? "Envío automático por email activo"
                : "Modo preautorización (/registro)"}
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Alumnos activos totales
              </span>
              <Waves className="h-5 w-5 text-teal-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {totalStudentsGlobal}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Métrica agregada entre todas las academias
            </p>
          </div>
        </div>

        {feedback ? (
          <ToastBanner
            type={feedback.type}
            message={feedback.text}
            onDismiss={() => setFeedback(null)}
          />
        ) : null}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "academies", label: `Academias (${academies.length})`, icon: Building2 },
              { id: "users", label: `Usuarios y Accesos (${profiles.length})`, icon: Users },
              { id: "invitations", label: `Invitar / Crear Usuario (${pendingInvitesCount})`, icon: MailPlus },
              { id: "audit", label: `Auditoría (${auditLogs.length})`, icon: History },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as SuperTab)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                    tab === t.id
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {tab === "academies" ? (
            <button
              type="button"
              onClick={openNewAcademy}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" /> Nueva academia
            </button>
          ) : tab === "audit" ? (
            <button
              type="button"
              onClick={exportAuditCsv}
              className="btn-secondary"
            >
              <Download className="h-4 w-4" /> Exportar auditoría CSV
            </button>
          ) : null}
        </div>

        {/* TAB 1: ACADEMIES */}
        {tab === "academies" ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {academies.map((a) => {
              const st = statsByAcademy[a.id] ?? {
                active_admins: 0,
                active_members: 0,
                pending_invitations: 0,
                active_students: 0,
                total_classes: 0,
              };
              const isEmpty = st.active_students === 0 && st.total_classes === 0;
              return (
                <div
                  key={a.id}
                  className="card p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          {a.name}
                        </h2>
                        <p className="text-xs font-mono text-slate-500">
                          slug: {a.slug} · {a.currency} · {a.timezone}
                        </p>
                      </div>
                      <StatusBadge
                        tone={
                          a.status === "active"
                            ? "emerald"
                            : a.status === "suspended"
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {a.status === "active"
                          ? "Activa"
                          : a.status === "suspended"
                            ? "Suspendida"
                            : "Archivada"}
                      </StatusBadge>
                    </div>

                    {a.suspended_reason && a.status === "suspended" ? (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                        <strong>Motivo de suspensión:</strong> {a.suspended_reason}
                      </div>
                    ) : null}

                    {st.active_admins === 0 && a.status === "active" ? (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800 flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>
                          Sin administrador activo todavía ({st.pending_invitations}{" "}
                          invitación pendiente). Asigna o invita un administrador.
                        </span>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="font-bold text-slate-900 text-sm">
                          {st.active_admins}
                        </p>
                        <p className="text-slate-500">Admins</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="font-bold text-slate-900 text-sm">
                          {st.active_members}
                        </p>
                        <p className="text-slate-500">Personal</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="font-bold text-slate-900 text-sm">
                          {st.active_students}
                        </p>
                        <p className="text-slate-500">Alumnos</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="font-bold text-slate-900 text-sm">
                          {st.total_classes}
                        </p>
                        <p className="text-slate-500">Clases</p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-500">
                      Contacto: {a.contact_email || "—"} ·{" "}
                      {a.contact_phone || "—"} · Creada {formatDate(a.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openEditAcademy(a)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {a.status === "active" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setActionModal({
                              kind: "academy_status",
                              academy: a,
                              nextStatus: "suspended",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" /> Suspender
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setActionModal({
                              kind: "academy_status",
                              academy: a,
                              nextStatus: "active",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Reactivar
                        </button>
                      )}

                      {a.status !== "archived" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setActionModal({
                              kind: "academy_status",
                              academy: a,
                              nextStatus: "archived",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Eliminación lógica (conserva historial)"
                        >
                          <Archive className="h-3.5 w-3.5" /> Archivar
                        </button>
                      ) : null}

                      {isEmpty ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setDeleteConfirmSlug("");
                            setActionModal({
                              kind: "academy_delete",
                              academy: a,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          title="Eliminar definitivamente (solo academias sin historial)"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* TAB 2: USERS & ACCESS */}
        {tab === "users" ? (
          <div className="space-y-4">
            <div className="card p-4">
              <div className="relative max-w-md">
                <Search className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Buscar usuario por nombre o correo..."
                  className="input-field pl-10"
                />
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 text-left">Usuario</th>
                      <th className="px-4 py-3 text-left">Estado global</th>
                      <th className="px-4 py-3 text-left">
                        Academias y Roles
                      </th>
                      <th className="px-4 py-3 text-right">
                        Acciones de seguridad
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredProfiles.map((u) => {
                      const userMems = membershipsByProfile[u.id] ?? [];
                      const isSelf = u.id === superadminProfile.id;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900">
                                {u.full_name || "Sin nombre"}
                              </span>
                              {u.is_superadmin ? (
                                <StatusBadge tone="amber">Superadmin</StatusBadge>
                              ) : null}
                              {u.must_change_password ? (
                                <StatusBadge tone="purple">
                                  Cambio clave pendiente
                                </StatusBadge>
                              ) : null}
                            </div>
                            <p className="text-xs text-slate-500">{u.email}</p>
                            {u.session_revoked_at ? (
                              <p className="text-[11px] text-slate-400">
                                Última revocación:{" "}
                                {formatDateTime(u.session_revoked_at)}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge
                              tone={
                                u.platform_status === "active"
                                  ? "emerald"
                                  : "rose"
                              }
                            >
                              {u.platform_status === "active"
                                ? "Activo"
                                : "Suspendido"}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3.5">
                            {userMems.length === 0 ? (
                              <span className="text-xs text-slate-400">
                                Sin academias asignadas
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {userMems.map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => {
                                      setMemModalUser(u);
                                      setMemAcademyId(m.academy_id);
                                      setMemRole(m.role);
                                      setMemStatus(m.status);
                                      setMemReason("");
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer transition ${
                                      m.status === "active"
                                        ? "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100"
                                        : "border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200"
                                    }`}
                                    title="Clic para editar membresía"
                                  >
                                    <span>{m.academy?.name ?? "Academia"}</span>
                                    <span className="font-bold">
                                      · {ROLE_LABELS[m.role]}
                                    </span>
                                    {m.status !== "active" ? (
                                      <span className="text-rose-600">
                                        ({m.status})
                                      </span>
                                    ) : null}
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setMemModalUser(u);
                                  setMemAcademyId(
                                    academies.find((a) => a.status === "active")
                                      ?.id ??
                                      academies[0]?.id ??
                                      ""
                                  );
                                  setMemRole("admin");
                                  setMemStatus("active");
                                  setMemReason("");
                                }}
                                className="btn-secondary text-xs py-1 px-2.5"
                              >
                                <UserPlus className="h-3.5 w-3.5" /> Asignar
                              </button>

                              {!isSelf ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionReason("");
                                      setActionModal({
                                        kind: "revoke_sessions",
                                        user: u,
                                      });
                                    }}
                                    className="rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                                    title="Revocar sesiones activas"
                                  >
                                    Revocar sesión
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionReason("");
                                      setActionModal({
                                        kind: "user_status",
                                        user: u,
                                        nextStatus:
                                          u.platform_status === "active"
                                            ? "suspended"
                                            : "active",
                                      });
                                    }}
                                    className={`rounded-xl border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                      u.platform_status === "active"
                                        ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                        : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    }`}
                                  >
                                    {u.platform_status === "active"
                                      ? "Suspender"
                                      : "Reactivar"}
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
          </div>
        ) : null}

        {/* TAB 3: INVITATIONS & CREATE USER */}
        {tab === "invitations" ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleInviteOrCreate}
              className="card p-6 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Invitar o crear perfil de usuario
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Asigna directamente el correo a una academia con su rol. Si ya existe la cuenta, la membresía se activa de inmediato.
                </p>
              </div>

              <div>
                <label className="label-field">Academia destino *</label>
                <select
                  required
                  value={invAcademyId}
                  onChange={(e) => setInvAcademyId(e.target.value)}
                  className="input-field"
                >
                  {academies
                    .filter((a) => a.status !== "archived")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.status === "active" ? "Activa" : "Suspendida"})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Correo electrónico *</label>
                  <input
                    type="email"
                    required
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value)}
                    placeholder="director@academia.com"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Nombre completo *</label>
                  <input
                    type="text"
                    required
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="Ej. Laura Méndez"
                    className="input-field"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Rol en la academia *</label>
                  <select
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="admin">Administrador de academia</option>
                    <option value="reception">Recepción</option>
                    <option value="instructor">Instructor</option>
                  </select>
                </div>

                <div>
                  <label className="label-field">Método de alta</label>
                  <select
                    value={invMode}
                    onChange={(e) =>
                      setInvMode(e.target.value as "invite" | "temp_password")
                    }
                    className="input-field"
                  >
                    <option value="invite">
                      Invitación segura (recomendado)
                    </option>
                    <option
                      value="temp_password"
                      disabled={!adminApiConfigured}
                    >
                      Crear con clave temporal{" "}
                      {!adminApiConfigured ? "(requiere service key)" : ""}
                    </option>
                  </select>
                </div>
              </div>

              {invMode === "temp_password" ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2">
                  <label className="label-field">
                    Contraseña temporal (mín. 8 caracteres) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={invTempPass}
                    onChange={(e) => setInvTempPass(e.target.value)}
                    placeholder="Nunca se guarda en texto plano"
                    className="input-field"
                  />
                  <p className="text-[11px] text-amber-900">
                    El sistema obligará a cambiar esta contraseña inmediatamente
                    al primer inicio de sesión.
                  </p>
                </div>
              ) : null}

              <div>
                <label className="label-field">Nota / Motivo (auditoría)</label>
                <input
                  type="text"
                  value={invReason}
                  onChange={(e) => setInvReason(e.target.value)}
                  placeholder="Ej. Alta inicial del administrador de sede norte"
                  className="input-field"
                />
              </div>

              <button
                type="submit"
                disabled={invSaving}
                className="btn-primary w-full"
              >
                <MailPlus className="h-4 w-4" />
                {invSaving
                  ? "Procesando..."
                  : invMode === "temp_password"
                    ? "Crear usuario con cambio de clave obligatorio"
                    : "Enviar / Registrar invitación"}
              </button>
            </form>

            {/* Invitations List */}
            <div className="card p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                Historial de invitaciones ({invitations.length})
              </h2>
              {invitations.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No hay invitaciones registradas todavía.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto pr-1">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {inv.email}
                        </p>
                        <p className="text-slate-500">
                          {inv.academy?.name ?? "Academia"} ·{" "}
                          <strong>{ROLE_LABELS[inv.role]}</strong> · Vence{" "}
                          {formatDate(inv.expires_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge
                          tone={
                            inv.status === "pending"
                              ? "amber"
                              : inv.status === "accepted"
                                ? "emerald"
                                : "neutral"
                          }
                        >
                          {inv.status === "pending"
                            ? "Pendiente"
                            : inv.status === "accepted"
                              ? "Aceptada"
                              : inv.status === "revoked"
                                ? "Revocada"
                                : "Expirada"}
                        </StatusBadge>
                        {inv.status === "pending" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActionReason("");
                              setActionModal({
                                kind: "revoke_invitation",
                                invitation: inv,
                              });
                            }}
                            className="text-rose-600 font-semibold hover:underline cursor-pointer"
                          >
                            Revocar
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 4: IMMUTABLE AUDIT LOG */}
        {tab === "audit" ? (
          <div className="space-y-4">
            <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Buscar por actor, correo, acción o motivo..."
                  className="input-field pl-10"
                />
              </div>
              <select
                value={auditAcademy}
                onChange={(e) => setAuditAcademy(e.target.value)}
                className="input-field"
              >
                <option value="all">Todas las academias (incluye global)</option>
                {academies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 text-left">Fecha</th>
                      <th className="px-4 py-3 text-left">Quién</th>
                      <th className="px-4 py-3 text-left">Acción</th>
                      <th className="px-4 py-3 text-left">Objetivo / Academia</th>
                      <th className="px-4 py-3 text-left">Motivo y Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredAudit.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          Sin eventos de auditoría para los filtros seleccionados.
                        </td>
                      </tr>
                    ) : (
                      filteredAudit.map((l) => (
                        <tr key={l.id} className="align-top hover:bg-slate-50/70">
                          <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                            {formatDateTime(l.created_at)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                            {l.actor_email || "Sistema"}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge
                              tone={
                                l.action.includes("suspended") ||
                                l.action.includes("revoked") ||
                                l.action.includes("deleted")
                                  ? "rose"
                                  : l.action.includes("created") ||
                                      l.action.includes("reactivated")
                                    ? "emerald"
                                    : "sky"
                              }
                            >
                              {ACTION_LABELS[l.action] ?? l.action}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <p className="font-semibold text-slate-900">
                              {l.target_label || l.target_id || "—"}
                            </p>
                            <p className="text-slate-500">
                              {l.academy?.name || "Nivel plataforma"}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 max-w-md space-y-1">
                            {l.reason ? <p>{l.reason}</p> : null}
                            {l.before_data || l.after_data ? (
                              <details className="text-[11px] text-slate-500">
                                <summary className="cursor-pointer font-semibold text-sky-700">
                                  Ver cambios
                                </summary>
                                <pre className="mt-1 rounded-lg bg-slate-100 p-2 overflow-x-auto text-[10px]">
                                  {JSON.stringify(
                                    { antes: l.before_data, despues: l.after_data },
                                    null,
                                    2
                                  )}
                                </pre>
                              </details>
                            ) : null}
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
      </main>

      {/* MODAL: Create / Edit Academy */}
      {academyModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingAcademy ? "Editar academia" : "Crear nueva academia"}
              </h2>
              <button
                type="button"
                onClick={() => setAcademyModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAcademy} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-field">Nombre de la academia *</label>
                  <input
                    type="text"
                    required
                    value={aName}
                    onChange={(e) => {
                      setAName(e.target.value);
                      if (!editingAcademy) setASlug(slugify(e.target.value));
                    }}
                    placeholder="Ej. AquaSport Norte"
                    className="input-field"
                  />
                </div>

                {!editingAcademy ? (
                  <div className="sm:col-span-2">
                    <label className="label-field">Identificador (slug) *</label>
                    <input
                      type="text"
                      required
                      value={aSlug}
                      onChange={(e) => setASlug(slugify(e.target.value))}
                      placeholder="aquasport-norte"
                      className="input-field font-mono text-xs"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="label-field">Correo de contacto</label>
                  <input
                    type="email"
                    value={aEmail}
                    onChange={(e) => setAEmail(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Teléfono</label>
                  <input
                    type="tel"
                    value={aPhone}
                    onChange={(e) => setAPhone(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Moneda</label>
                  <input
                    type="text"
                    value={aCurrency}
                    onChange={(e) => setACurrency(e.target.value.toUpperCase())}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-field">Zona horaria</label>
                  <input
                    type="text"
                    value={aTimezone}
                    onChange={(e) => setATimezone(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-field">Dirección</label>
                  <input
                    type="text"
                    value={aAddress}
                    onChange={(e) => setAAddress(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>

              {!editingAcademy ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3">
                  <p className="text-xs font-bold text-sky-900">
                    Administrador inicial de la academia (recomendado)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-field">Correo del admin</label>
                      <input
                        type="email"
                        value={aInitAdminEmail}
                        onChange={(e) => setAInitAdminEmail(e.target.value)}
                        placeholder="admin@academia.com"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-field">Nombre del admin</label>
                      <input
                        type="text"
                        value={aInitAdminName}
                        onChange={(e) => setAInitAdminName(e.target.value)}
                        placeholder="Nombre completo"
                        className="input-field"
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              <div>
                <label className="label-field">Notas internas</label>
                <textarea
                  rows={2}
                  value={aNotes}
                  onChange={(e) => setANotes(e.target.value)}
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAcademyModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={academySaving}
                  className="btn-primary"
                >
                  {academySaving ? "Guardando..." : "Guardar academia"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* MODAL: Assign / Edit Academy Membership */}
      {memModalUser ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Gestionar membresía de academia
                </h2>
                <p className="text-xs text-slate-500">{memModalUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setMemModalUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMembership} className="space-y-4">
              <div>
                <label className="label-field">Academia *</label>
                <select
                  required
                  value={memAcademyId}
                  onChange={(e) => setMemAcademyId(e.target.value)}
                  className="input-field"
                >
                  {academies.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-field">Rol en academia *</label>
                  <select
                    value={memRole}
                    onChange={(e) => setMemRole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="admin">Administrador</option>
                    <option value="reception">Recepción</option>
                    <option value="instructor">Instructor</option>
                  </select>
                </div>
                <div>
                  <label className="label-field">Estado *</label>
                  <select
                    value={memStatus}
                    onChange={(e) =>
                      setMemStatus(e.target.value as MembershipStatus)
                    }
                    className="input-field"
                  >
                    <option value="active">Activo</option>
                    <option value="suspended">Suspendido</option>
                    <option value="revoked">Revocado</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="label-field">Motivo para auditoría *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={memReason}
                  onChange={(e) => setMemReason(e.target.value)}
                  placeholder="Ej. Asignación de rol de administrador"
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setMemModalUser(null)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={memSaving}
                  className="btn-primary"
                >
                  {memSaving ? "Guardando..." : "Guardar membresía"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* MODAL: Confirmation + Mandatory Audit Reason */}
      {actionModal ? (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              {actionModal.kind === "academy_status"
                ? actionModal.nextStatus === "suspended"
                  ? `Suspender "${actionModal.academy.name}"`
                  : actionModal.nextStatus === "archived"
                    ? `Archivar "${actionModal.academy.name}" (baja lógica)`
                    : `Reactivar "${actionModal.academy.name}"`
                : actionModal.kind === "academy_delete"
                  ? `Eliminar permanentemente "${actionModal.academy.name}"`
                  : actionModal.kind === "user_status"
                    ? actionModal.nextStatus === "suspended"
                      ? `Suspender globalmente a ${actionModal.user.email}`
                      : `Reactivar a ${actionModal.user.email}`
                    : actionModal.kind === "revoke_sessions"
                      ? `Revocar sesiones de ${actionModal.user.email}`
                      : `Revocar invitación a ${actionModal.invitation.email}`}
            </h3>

            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              {actionModal.kind === "academy_status" &&
              actionModal.nextStatus === "suspended"
                ? "Se bloqueará inmediatamente el acceso de todos los usuarios de esta academia sin borrar ningún dato."
                : actionModal.kind === "academy_status" &&
                    actionModal.nextStatus === "archived"
                  ? "La academia quedará archivada e inaccesible, conservando intacto todo su historial para auditoría."
                  : actionModal.kind === "academy_delete"
                    ? "Solo se permite en academias sin historial operativo. Esta acción no se puede deshacer."
                    : actionModal.kind === "revoke_sessions"
                      ? "Invalidará los tokens de sesión actuales y obligará al usuario a autenticarse nuevamente."
                      : "Esta acción quedará registrada de forma permanente en el historial de auditoría."}
            </p>

            <form
              onSubmit={handleConfirmAuditedAction}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="label-field">
                  Motivo obligatorio (auditoría) *
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Describe el motivo de esta acción..."
                  className="input-field"
                />
              </div>

              {actionModal.kind === "academy_delete" ? (
                <div>
                  <label className="label-field">
                    Escribe <code>{actionModal.academy.slug}</code> para confirmar *
                  </label>
                  <input
                    type="text"
                    required
                    value={deleteConfirmSlug}
                    onChange={(e) => setDeleteConfirmSlug(e.target.value)}
                    placeholder={actionModal.academy.slug}
                    className="input-field font-mono text-xs"
                  />
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  disabled={actionBusy}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className={
                    actionModal.kind === "academy_status" &&
                    actionModal.nextStatus === "active"
                      ? "btn-primary"
                      : actionModal.kind === "user_status" &&
                          actionModal.nextStatus === "active"
                        ? "btn-primary"
                        : "btn-danger"
                  }
                >
                  {actionBusy ? "Ejecutando..." : "Confirmar y auditar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
