"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  UserCog,
  Users,
  Waves,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn, ROLE_LABELS } from "@/lib/format";
import type { Profile, UserRole } from "@/lib/types";
import { StatusBadge } from "./StatusBadge";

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
  academyName,
  hasDemoData,
  children,
}: {
  profile: Profile;
  academyName: string;
  hasDemoData: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(profile.role)
  );

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0c2d48] text-slate-100">
      <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30">
          <Waves className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white leading-tight">
            {academyName}
          </p>
          <p className="text-[11px] text-sky-200/80">Control diario</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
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
          <div className="mt-2">
            <span className="inline-flex items-center rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-semibold text-sky-200 ring-1 ring-sky-400/30">
              {ROLE_LABELS[profile.role]}
            </span>
          </div>
        </div>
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
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Top Bar */}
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
        <StatusBadge tone="sky">{ROLE_LABELS[profile.role]}</StatusBadge>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl relative">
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

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {hasDemoData ? (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Modo con datos de demostración activos:</strong> los
              registros de prueba se muestran claramente marcados con la
              etiqueta <span className="font-bold">[DEMO]</span> y separados de
              los datos reales.
            </span>
            {profile.role === "admin" ? (
              <Link
                href="/configuracion#demo"
                className="font-semibold underline hover:text-amber-950"
              >
                Administrar datos demo
              </Link>
            ) : null}
          </div>
        ) : null}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
