"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckSquare,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  Waves,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { switchActiveAcademyAction } from "@/actions/instructors";
import { cn, ROLE_LABELS } from "@/lib/format";
import type { Academy, Profile, UserRole } from "@/lib/types";
import { StatusBadge } from "./StatusBadge";
import { PwaInstallButton } from "@/components/pwa/PwaInstallButton";
import { RememberAcademy } from "./RememberAcademy";
import { ViewModeToggle, useViewMode } from "./ViewModeProvider";
import { APP_NAME } from "@/lib/brand";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Panel Principal",
    icon: LayoutDashboard,
    roles: ["admin", "reception", "instructor"],
  },
  {
    href: "/alumnos",
    label: "Alumnos",
    icon: Users,
    roles: ["admin", "reception", "instructor"],
  },
  {
    href: "/acceso-clientes",
    label: "Portal Clientes",
    icon: UserCheck,
    roles: ["admin", "reception"],
  },
  {
    href: "/paquetes",
    label: "Paquetes y Saldos",
    icon: Package,
    roles: ["admin", "reception"],
  },
  {
    href: "/clases",
    label: "Horarios y Clases",
    icon: CalendarDays,
    roles: ["admin", "reception", "instructor"],
  },
  {
    href: "/asistencia",
    label: "Asistencia",
    icon: CheckSquare,
    roles: ["admin", "reception", "instructor"],
  },
  {
    href: "/instructores",
    label: "Instructores y Usuarios",
    icon: UserCog,
    roles: ["admin", "reception"],
  },
  {
    href: "/pagos",
    label: "Pagos",
    icon: CreditCard,
    roles: ["admin", "reception"],
  },
  {
    href: "/reportes",
    label: "Reportes",
    icon: BarChart3,
    roles: ["admin", "reception"],
  },
  {
    href: "/configuracion",
    label: "Configuración",
    icon: Settings,
    roles: ["admin", "reception"],
  },
];

export function AppShell({
  profile,
  academyRole,
  academy,
  academies,
  academyName,
  hasDemoData,
  children,
}: {
  profile: Profile;
  academyRole: UserRole;
  academy: Academy;
  academies: Academy[];
  academyName: string;
  hasDemoData: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { easyMode } = useViewMode();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [switching, setSwitching] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(academyRole)
  );

  const easyBottomTabs =
    academyRole === "instructor"
      ? [
          { href: "/dashboard", label: "Inicio", icon: LayoutDashboard },
          { href: "/asistencia", label: "Lista", icon: CheckSquare },
          { href: "/clases", label: "Clases", icon: CalendarDays },
          { href: "/alumnos", label: "Alumnos", icon: Users },
        ]
      : [
          { href: "/dashboard", label: "Inicio", icon: LayoutDashboard },
          { href: "/asistencia", label: "Lista", icon: CheckSquare },
          { href: "/alumnos", label: "Alumnos", icon: Users },
          { href: "/pagos", label: "Pagos", icon: CreditCard },
        ];

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleSwitchAcademy(nextId: string) {
    if (nextId === academy.id) return;
    setSwitching(true);
    const res = await switchActiveAcademyAction(nextId);
    setSwitching(false);
    if (res.ok) {
      router.push("/dashboard");
      router.refresh();
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0c2d48] text-slate-100">
      <div className="px-5 py-5 border-b border-white/10 space-y-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
            <Waves className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white leading-tight">
              {academyName}
            </p>
            <p className="text-[11px] text-sky-200/80">
              {APP_NAME} · Control diario
            </p>
          </div>
        </div>

        {academies.length > 1 ? (
          <div className="flex items-center gap-2 rounded-xl bg-white/10 px-2.5 py-1.5">
            <Building2 className="h-3.5 w-3.5 text-sky-300 shrink-0" />
            <select
              value={academy.id}
              disabled={switching}
              onChange={(e) => handleSwitchAcademy(e.target.value)}
              aria-label="Cambiar academia activa"
              className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
            >
              {academies.map((a) => (
                <option key={a.id} value={a.id} className="text-slate-900">
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {profile.is_superadmin ? (
          <Link
            href="/superadmin"
            onClick={() => setMobileOpen(false)}
            className="mb-3 flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/30 hover:bg-amber-400/25 transition"
          >
            <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-amber-300" />
            <span className="truncate">Panel Superadmin</span>
          </Link>
        ) : null}

        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href ||
            (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition",
                active
                  ? "bg-sky-500/20 text-white ring-1 ring-sky-400/30"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              )}
            >
              <Icon
                className={cn(
                  "h-4.5 w-4.5 shrink-0",
                  active ? "text-sky-300" : "text-slate-400"
                )}
              />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4 space-y-3">
        <div className="rounded-xl bg-white/5 p-3">
          <p className="truncate text-sm font-semibold text-white">
            {profile.full_name || profile.email}
          </p>
          <p className="truncate text-xs text-slate-300">{profile.email}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="inline-flex items-center rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-semibold text-sky-200 ring-1 ring-sky-400/30">
              {ROLE_LABELS[academyRole]}
            </span>
            {profile.is_superadmin ? (
              <span className="inline-flex items-center rounded-md bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/30">
                Superadmin
              </span>
            ) : null}
          </div>
        </div>
        <ViewModeToggle variant="sidebar" />
        <PwaInstallButton variant="sidebar" label="Instalar app" />
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? "Cerrando sesión..." : "Cerrar sesión"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      <RememberAcademy academyName={academyName} />
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col z-30">
        {sidebarContent}
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur-xs px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Abrir menú"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="h-5 w-5 text-sky-600 shrink-0" />
            <span className="truncate font-bold text-slate-900 text-sm">
              {academyName}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <ViewModeToggle variant="header-light" />
          <PwaInstallButton variant="mobile-light" label="Instalar" />
          {!easyMode ? (
            <StatusBadge tone="sky">{ROLE_LABELS[academyRole]}</StatusBadge>
          ) : null}
        </div>
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      ) : null}

      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {hasDemoData ? (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Modo con datos de demostración activos:</strong> los
              registros de prueba se muestran claramente marcados con la
              etiqueta <span className="font-bold">[DEMO]</span> y separados de
              los datos reales.
            </span>
            {academyRole === "admin" ? (
              <Link
                href="/configuracion#demo"
                className="font-semibold underline hover:text-amber-950"
              >
                Administrar datos demo
              </Link>
            ) : null}
          </div>
        ) : null}
        <main
          className={cn(
            "flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto",
            easyMode && "pb-28 lg:pb-8"
          )}
        >
          {children}
        </main>
      </div>

      {/* Fixed Bottom Navigation Bar for Phones/Tablets when Modo Fácil is ON */}
      {easyMode ? (
        <nav
          aria-label="Navegación rápida Modo Fácil"
          className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white border-t-2 border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 gap-1 px-1.5 py-1.5">
            {easyBottomTabs.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== "/dashboard" &&
                  pathname.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 min-h-[60px] text-xs font-bold transition",
                    active
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate leading-none">{item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 min-h-[60px] text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="h-5 w-5 shrink-0" />
              <span className="truncate leading-none">Más</span>
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
