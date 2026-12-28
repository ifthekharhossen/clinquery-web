import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Upload,
  Gauge,
  Search,
  Filter,
  BarChart3,
  GitBranch,
  FileText,
  Shield,
  BookOpen,
  ScrollText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Bell,
  User,
  Wifi,
  WifiOff,
  ChevronRight,
  Database,
  Activity,
} from "lucide-react";
import { useWorkspace } from "../../state/WorkspaceContext";

type NavItem = { to: string; label: string; icon: LucideIcon };
export const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/ingestion", label: "Data Ingestion", icon: Upload },
      { to: "/quality", label: "Data Quality", icon: Gauge },
    ],
  },
  {
    label: "Research",
    items: [
      { to: "/query", label: "Research Workspace", icon: Search },
      { to: "/cohorts", label: "Cohort Builder", icon: Filter },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Governance",
    items: [
      { to: "/lineage", label: "Data Lineage", icon: GitBranch },
      { to: "/reports", label: "Research Reports", icon: FileText },
      { to: "/privacy", label: "Privacy Center", icon: Shield },
      { to: "/dictionary", label: "Data Dictionary", icon: BookOpen },
      { to: "/audit", label: "Audit History", icon: ScrollText },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const allItems: NavItem[] = navGroups.reduce<NavItem[]>((acc, g) => acc.concat(g.items), []);

export default function Layout() {
  const [small, setSmall] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menu, setMenu] = useState<"" | "n" | "u">("");
  const menuRef = useRef<HTMLDivElement>(null);
  const { apiOnline, databaseReady, audit } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const activeItem = allItems.find((n) => n.to === location.pathname) ?? allItems[0];
  const activeGroup = navGroups.find((g) => g.items.some((i) => i.to === location.pathname))?.label ?? "Workspace";

  useEffect(() => {
    setMenu("");
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu("");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu("");
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  const issueCount = (audit?.rejections.length ?? 0) + (audit?.duplicates.length ?? 0);
  const dotClass = apiOnline === false ? "bg-bad" : apiOnline === true && databaseReady ? "bg-ok" : "bg-warn";
  const statusLabel = apiOnline === undefined ? "Checking API…" : apiOnline === false ? "API offline" : databaseReady ? "Dataset ready" : "Waiting for dataset";
  const headerLabel = apiOnline === undefined ? "Checking…" : apiOnline === false ? "API offline" : databaseReady ? "Dataset ready" : "No dataset";

  const sidebarContent = (isCollapsed: boolean, onCloseMobile?: () => void) => (
    <div className="flex flex-col h-full">
      <div className={`flex items-center ${isCollapsed ? "justify-center" : "justify-between"} gap-2 px-3 h-14 border-b border-line shrink-0`}>
        <NavLink to="/" onClick={onCloseMobile} className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border border-cyan/30 shadow-[0_0_16px_rgba(34,211,238,0.18)]" style={{ background: "linear-gradient(135deg, rgba(34,211,238,0.22), rgba(139,92,246,0.24))" }}>
            <Activity size={16} className="text-cyan" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0 leading-none">
              <div className="font-display text-[15px] font-semibold tracking-tight text-white truncate">
                Clin<span className="text-cyan">Query</span>
              </div>
              <div className="text-[10px] text-muted mt-1 tracking-wide truncate">Clinical Intelligence</div>
            </div>
          )}
        </NavLink>
        {onCloseMobile ? (
          <button aria-label="Close navigation" onClick={onCloseMobile} className="p-1 rounded-md text-muted hover:text-white hover:bg-raised shrink-0">
            <X size={18} />
          </button>
        ) : !isCollapsed ? (
          <button aria-label="Collapse sidebar" onClick={() => setSmall(true)} className="p-1 rounded-md text-muted hover:text-cyan hover:bg-raised shrink-0" title="Collapse sidebar">
            <PanelLeftClose size={16} />
          </button>
        ) : null}
      </div>

      {isCollapsed && !onCloseMobile && (
        <div className="flex justify-center pt-2.5">
          <button aria-label="Expand sidebar" onClick={() => setSmall(false)} className="p-1.5 rounded-md text-muted hover:text-cyan hover:bg-raised" title="Expand sidebar">
            <PanelLeftOpen size={16} />
          </button>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!isCollapsed && (
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted/65">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  title={label}
                  aria-label={label}
                  end={to === "/"}
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `relative flex items-center ${isCollapsed ? "justify-center" : ""} gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-all duration-150 ${
                      isActive
                        ? "bg-gradient-to-r from-cyan/[0.14] via-blue/[0.06] to-transparent text-cyan font-medium border border-cyan/20 shadow-[inset_2px_0_0_#22d3ee]"
                        : "text-muted border border-transparent hover:text-white hover:bg-raised/60"
                    }`
                  }
                >
                  <Icon size={16} className="shrink-0" />
                  {!isCollapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {!isCollapsed && (
        <div className="m-3 rounded-xl border border-line bg-raised/50 p-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Database size={11} className="text-cyan" /> Local Store
            </span>
            <span className="text-[10px] font-mono text-cyan/90">v2.0</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-white">
            <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass} ${apiOnline && databaseReady ? "shadow-[0_0_8px_#22c55e]" : ""}`} />
            <span className="truncate">{statusLabel}</span>
          </div>
          <div className="text-[10.5px] text-muted mt-1">k ≥ 10 · Synthetic Sandbox</div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-clip">
      <aside className={`hidden md:block sticky top-0 h-screen ${small ? "w-[64px]" : "w-60"} shrink-0 bg-side border-r border-line transition-all duration-200 z-20`}>
        {sidebarContent(small)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="relative z-50 w-64 max-w-[82vw] h-full bg-side border-r border-line shadow-2xl">
            {sidebarContent(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 px-3 sm:px-5 md:px-7 h-14 border-b border-line bg-ink/95 backdrop-blur-xl">
          <div className="flex items-center gap-2 min-w-0 text-[13px]">
            <button aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="md:hidden p-1.5 rounded-lg text-cyan hover:bg-raised shrink-0">
              <Menu size={20} />
            </button>
            <div className="truncate flex items-center gap-1.5">
              <span className="text-muted hidden sm:inline">{activeGroup}</span>
              <ChevronRight size={13} className="text-muted/60 hidden sm:inline shrink-0" />
              <span className="font-medium text-white truncate">{activeItem.label}</span>
            </div>
          </div>

          <div ref={menuRef} className="relative flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigate("/settings")}
              className="flex items-center gap-2 rounded-full border border-line bg-card px-2.5 sm:px-3 py-1 text-xs font-medium hover:border-cyan/40 transition whitespace-nowrap"
              title="Backend and dataset status"
            >
              {apiOnline === false ? (
                <WifiOff size={13} className="text-bad shrink-0" />
              ) : (
                <Wifi size={13} className={databaseReady ? "text-ok shrink-0" : "text-warn shrink-0"} />
              )}
              <span className="hidden sm:inline text-text">{headerLabel}</span>
            </button>
            <button
              aria-label="Notifications"
              aria-expanded={menu === "n"}
              title="Notifications"
              onClick={() => setMenu(menu === "n" ? "" : "n")}
              className="relative p-2 rounded-lg text-muted hover:text-cyan hover:bg-raised/70 transition"
            >
              <Bell size={16} />
              {issueCount > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-warn ring-2 ring-ink" />}
            </button>
            <button
              aria-label="Local profile"
              aria-expanded={menu === "u"}
              title="Local workspace profile"
              onClick={() => setMenu(menu === "u" ? "" : "u")}
              className="rounded-full border border-line bg-raised p-1.5 text-muted hover:text-cyan hover:border-cyan/40 transition"
            >
              <User size={15} />
            </button>
            {menu && (
              <div
                role="dialog"
                aria-label={menu === "n" ? "System notifications" : "Local workspace profile"}
                className="absolute right-0 top-12 z-40 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-white/[0.12] bg-card p-4 shadow-2xl"
              >
                {menu === "n" ? (
                  <>
                    <div className="flex items-center justify-between mb-2">
                      <b className="text-sm text-white">System notifications</b>
                      <span className="pill-muted text-[10px]">Live</span>
                    </div>
                    {apiOnline === false ? (
                      <p className="text-sm text-bad">Backend is unreachable. Start the FastAPI server.</p>
                    ) : (
                      <p className="text-sm text-text/90">{databaseReady ? "Dataset is processed and ready for analysis." : "Backend is online. No dataset processed yet."}</p>
                    )}
                    <p className="text-xs text-muted mt-2">{issueCount ? `${issueCount} audit categories recorded.` : "No audit summary available yet."}</p>
                    <button className="inline-flex items-center gap-1 whitespace-nowrap text-cyan text-xs font-medium mt-3 hover:underline" onClick={() => { setMenu(""); navigate("/audit"); }}>
                      Open audit history <ChevronRight size={14} />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-3">
                      <div className="rounded-full bg-raised border border-cyan/25 p-2 text-cyan shrink-0"><User size={17} /></div>
                      <div className="min-w-0">
                        <b className="text-sm text-white">Local workspace</b>
                        <p className="text-xs text-muted truncate">Unauthenticated research sandbox</p>
                      </div>
                    </div>
                    <div className="border-t border-line mt-3 pt-3 text-xs text-muted space-y-1.5">
                      <div className="flex justify-between"><span>Authentication</span><span className="text-text">Not configured</span></div>
                      <div className="flex justify-between"><span>Storage</span><span className="text-text">SQLite (WAL)</span></div>
                      <div className="flex justify-between"><span>Disclosure rule</span><span className="text-ok">k ≥ 10 aggregate</span></div>
                    </div>
                    <button className="inline-flex items-center gap-1 whitespace-nowrap text-cyan text-xs font-medium mt-3 hover:underline" onClick={() => { setMenu(""); navigate("/settings"); }}>
                      Workspace settings <ChevronRight size={14} />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </header>
        <main className="p-3.5 sm:p-5 md:p-7 max-w-[1440px] mx-auto w-full min-w-0 flex-1">
          <Outlet />
        </main>
        <footer className="px-4 md:px-7 py-3.5 border-t border-line text-[11px] text-muted flex flex-wrap items-center justify-between gap-2">
          <span>ClinQuery 2.0 · Clinical Data Intelligence Platform</span>
          <span>Synthetic demonstration only · Aggregate disclosure control (k ≥ 10)</span>
        </footer>
      </div>
    </div>
  );
}
