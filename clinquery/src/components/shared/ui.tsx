import { ReactNode } from "react";

export const Page = ({
  title,
  sub,
  badge,
  actions,
  children,
}: {
  title: string;
  sub: string;
  badge?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <div className="space-y-5">
    <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3.5 pb-1">
      <div className="min-w-0">
        {badge && <div className="mb-2">{badge}</div>}
        <h1 className="text-2xl md:text-[28px] font-semibold leading-tight text-white">{title}</h1>
        <p className="text-muted text-[13.5px] leading-relaxed mt-1.5 max-w-2xl">{sub}</p>
      </div>
      {actions && <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
    {children}
  </div>
);

const tones: Record<string, string> = {
  Success: "pill-ok",
  Resolved: "pill-ok",
  PASS: "pill-ok",
  Active: "pill-ok",
  Supported: "pill-ok",
  completed: "pill-ok",
  complete: "pill-ok",
  low: "pill-ok",
  Flagged: "pill-warn",
  Warning: "pill-warn",
  Skipped: "pill-warn",
  complete_with_skips: "pill-warn",
  complete_with_rejections: "pill-warn",
  medium: "pill-warn",
  Rejected: "pill-bad",
  "Rejected (Unsafe)": "pill-bad",
  "Rejected in Query": "pill-bad",
  FAIL: "pill-bad",
  Blocked: "pill-bad",
  high: "pill-bad",
  "Not Implemented": "pill-muted",
};

export const Badge = ({ v }: { v: string }) => {
  const label = v.replace(/_/g, " ");
  return <span className={`${tones[v] ?? "pill-cyan"} capitalize`}>{label}</span>;
};

export const Stat = ({
  label,
  value,
  sub,
  icon,
  tone = "default",
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "ok" | "cyan" | "warn" | "violet";
  onClick?: () => void;
}) => {
  const accentBar: Record<string, string> = {
    default: "from-white/15 to-transparent",
    ok: "from-ok/75 via-ok/30 to-transparent",
    cyan: "from-cyan/80 via-blue/40 to-transparent",
    warn: "from-warn/80 via-warn/30 to-transparent",
    violet: "from-violet/80 via-blue/35 to-transparent",
  };
  const iconTone: Record<string, string> = {
    default: "text-cyan border-white/[0.08] bg-raised/80",
    ok: "text-ok border-ok/25 bg-ok/10",
    cyan: "text-cyan border-cyan/25 bg-cyan/10",
    warn: "text-warn border-warn/25 bg-warn/10",
    violet: "text-violet border-violet/25 bg-violet/10",
  };
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={`card relative text-left min-w-0 overflow-hidden w-full flex flex-col justify-between ${onClick ? "lift" : ""}`}
    >
      <span className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${accentBar[tone]}`} />
      <div className="flex items-start justify-between gap-2.5 w-full">
        <div className="text-[11px] font-medium uppercase tracking-[0.07em] text-muted leading-tight pt-1">{label}</div>
        {icon && <div className={`icon-chip ${iconTone[tone]}`}>{icon}</div>}
      </div>
      <div className="font-display text-2xl sm:text-[26px] font-semibold mt-3 break-words leading-none tabular-nums text-white">
        {value}
      </div>
      {sub && <div className="text-[11.5px] text-muted mt-2 leading-snug">{sub}</div>}
    </button>
  );
};

export const Bar = ({ value, tone = "cyan" }: { value: number; tone?: "cyan" | "ok" | "violet" | "warn" }) => {
  const grad: Record<string, string> = {
    cyan: "from-cyan to-blue",
    ok: "from-ok to-cyan",
    violet: "from-violet to-blue",
    warn: "from-warn to-bad",
  };
  return (
    <div role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-side border border-white/[0.05] overflow-hidden">
      <div className={`h-full rounded-full bg-gradient-to-r ${grad[tone]} transition-all duration-300`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
};

export const SectionHeader = ({
  title,
  sub,
  icon,
  action,
}: {
  title: string;
  sub?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="flex flex-wrap items-start justify-between gap-2.5 mb-3.5">
    <div className="flex items-start gap-2.5 min-w-0">
      {icon && <div className="icon-chip text-cyan mt-0.5">{icon}</div>}
      <div className="min-w-0">
        <h2 className="text-[15.5px] font-semibold text-white leading-snug">{title}</h2>
        {sub && <p className="text-xs text-muted mt-0.5 leading-relaxed">{sub}</p>}
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const EmptyState = ({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) => (
  <div className="card text-center py-10 space-y-2">
    <h3 className="text-base font-medium text-white">{title}</h3>
    <p className="text-sm text-muted max-w-md mx-auto">{message}</p>
    {action && <div className="pt-2">{action}</div>}
  </div>
);
