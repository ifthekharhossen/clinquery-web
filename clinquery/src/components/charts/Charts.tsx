import { useId } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  LineChart,
  Line,
  CartesianGrid,
  Legend,
  LabelList,
} from "recharts";

const tip = {
  contentStyle: {
    background: "#0F1726",
    border: "1px solid rgba(148,163,184,0.22)",
    borderRadius: "10px",
    fontSize: "12px",
    boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
  },
  itemStyle: { color: "#F1F5F9" },
  labelStyle: { color: "#94A3B8", marginBottom: "2px", fontWeight: 500 },
};
const DONUT_COLORS = ["#22C55E", "#EF4444", "#F59E0B", "#3B82F6", "#8B5CF6"];

type D = { name: string; value: number }[];

const fmtCountTick = (v: number) => {
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(v);
};

export const Columns = ({
  data,
  log,
  height = 240,
  angleLabels = false,
  tone = "cyan",
}: {
  data: D;
  log?: boolean;
  height?: number;
  angleLabels?: boolean;
  tone?: "cyan" | "violet";
}) => {
  const gradId = `col-${useId().replace(/:/g, "")}`;
  const useLog = Boolean(log && data.length > 0 && data.every((d) => d.value > 0));
  const [cTop, cBot] = tone === "violet" ? ["#A78BFA", "#6366F1"] : ["#22D3EE", "#2563EB"];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, left: -2, bottom: angleLabels ? 36 : 16 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={cTop} stopOpacity={0.95} />
            <stop offset="100%" stopColor={cBot} stopOpacity={0.72} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" vertical={false} />
        <XAxis
          dataKey="name"
          stroke="#94A3B8"
          axisLine={{ stroke: "rgba(148,163,184,0.14)" }}
          tickLine={false}
          fontSize={10.5}
          interval={0}
          tickMargin={angleLabels ? 8 : 7}
          angle={angleLabels ? -34 : 0}
          textAnchor={angleLabels ? "end" : "middle"}
          tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)}
        />
        <YAxis
          stroke="#94A3B8"
          axisLine={false}
          tickLine={false}
          fontSize={10.5}
          scale={useLog ? "log" : "auto"}
          domain={useLog ? [100, "auto"] : [0, "auto"]}
          allowDataOverflow={useLog}
          tickFormatter={fmtCountTick}
        />
        <Tooltip {...tip} formatter={(v: number) => [v.toLocaleString(), "Count"]} cursor={{ fill: "rgba(34,211,238,0.06)" }} />
        <Bar dataKey="value" fill={`url(#${gradId})`} radius={[6, 6, 0, 0]} maxBarSize={56} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
};

export const HorizontalBars = ({
  data,
  height = 290,
  tone = "cyan",
}: {
  data: D;
  height?: number;
  tone?: "cyan" | "violet";
}) => {
  const gradId = `hbar-${useId().replace(/:/g, "")}`;
  const [cStart, cEnd] = tone === "violet" ? ["#6366F1", "#A78BFA"] : ["#0284C7", "#22D3EE"];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 44, left: 4, bottom: 4 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={cStart} stopOpacity={0.85} />
            <stop offset="100%" stopColor={cEnd} stopOpacity={0.98} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.07)" horizontal={false} />
        <XAxis type="number" stroke="#94A3B8" axisLine={false} tickLine={false} fontSize={10.5} tickFormatter={fmtCountTick} />
        <YAxis
          type="category"
          dataKey="name"
          stroke="#CBD5E1"
          axisLine={false}
          tickLine={false}
          fontSize={10.5}
          width={142}
          tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)}
        />
        <Tooltip {...tip} formatter={(v: number) => [v.toLocaleString(), "Patients"]} cursor={{ fill: "rgba(34,211,238,0.05)" }} />
        <Bar dataKey="value" fill={`url(#${gradId})`} radius={[0, 5, 5, 0]} barSize={16} isAnimationActive={false}>
          <LabelList dataKey="value" position="right" formatter={(v: number) => v.toLocaleString()} fill="#94A3B8" fontSize={10} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};

export const Donut = ({
  data,
  centerLabel,
  centerValue,
}: {
  data: D;
  centerLabel?: string;
  centerValue?: string;
}) => {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const nonZero = data.map((d, i) => ({ ...d, color: DONUT_COLORS[i % DONUT_COLORS.length] })).filter((d) => d.value > 0);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-full h-[200px]">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie data={[{ name: "bg", value: 1 }]} dataKey="value" innerRadius={58} outerRadius={86} fill="rgba(255,255,255,0.04)" stroke="none" isAnimationActive={false} />
            <Pie
              data={nonZero}
              dataKey="value"
              nameKey="name"
              innerRadius={60}
              outerRadius={84}
              paddingAngle={1.2}
              isAnimationActive={false}
              stroke="#0F1726"
              strokeWidth={2}
            >
              {nonZero.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip {...tip} formatter={(v: number) => [`${v.toLocaleString()} (${total ? ((v / total) * 100).toFixed(2) : "0.00"}%)`, "Rows"]} />
          </PieChart>
        </ResponsiveContainer>
        {centerValue && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <div className="font-display text-xl font-semibold leading-none text-white tabular-nums">{centerValue}</div>
            {centerLabel && <div className="text-[10.5px] text-muted mt-1.5">{centerLabel}</div>}
          </div>
        )}
      </div>
      <div className="w-full space-y-1.5 text-xs pt-1 border-t border-line">
        {data.map((d, i) => {
          const pct = total ? ((d.value / total) * 100).toFixed(2) : "0.00";
          return (
            <div key={d.name} className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                <span className="text-muted">{d.name}</span>
              </div>
              <div className="tabular-nums shrink-0">
                <span className="font-medium text-white">{d.value.toLocaleString()}</span>
                <span className="text-muted ml-1.5 text-[11px]">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const TrendLine = ({
  data,
  unit,
}: {
  data: { name: string; mean: number | null; median: number | null }[];
  unit?: string;
}) => (
  <ResponsiveContainer width="100%" height={245}>
    <LineChart data={data} margin={{ top: 10, right: 16, left: -4, bottom: 8 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" vertical={false} />
      <XAxis dataKey="name" stroke="#94A3B8" axisLine={{ stroke: "rgba(148,163,184,0.14)" }} tickLine={false} fontSize={10.5} />
      <YAxis stroke="#94A3B8" axisLine={false} tickLine={false} fontSize={10.5} />
      <Tooltip {...tip} formatter={(v: number, name: string) => [`${v}${unit ? ` ${unit}` : ""}`, name]} />
      <Legend iconType="circle" wrapperStyle={{ fontSize: "11px", color: "#94A3B8", paddingTop: "8px" }} />
      <Line type="monotone" dataKey="mean" name="Mean" stroke="#22D3EE" strokeWidth={2.2} dot={{ r: 2.8, fill: "#22D3EE" }} activeDot={{ r: 4.5 }} connectNulls={false} isAnimationActive={false} />
      <Line type="monotone" dataKey="median" name="Median" stroke="#A78BFA" strokeWidth={2.2} strokeDasharray="4 3" dot={{ r: 2.8, fill: "#A78BFA" }} activeDot={{ r: 4.5 }} connectNulls={false} isAnimationActive={false} />
    </LineChart>
  </ResponsiveContainer>
);

export const Timeline = ({ data }: { data: D }) => {
  const gradId = `area-${useId().replace(/:/g, "")}`;
  return (
    <ResponsiveContainer width="100%" height={245}>
      <AreaChart data={data} margin={{ top: 10, right: 14, left: -4, bottom: 8 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.30} />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" vertical={false} />
        <XAxis dataKey="name" stroke="#94A3B8" axisLine={{ stroke: "rgba(148,163,184,0.14)" }} tickLine={false} fontSize={10.5} />
        <YAxis stroke="#94A3B8" axisLine={false} tickLine={false} fontSize={10.5} tickFormatter={fmtCountTick} />
        <Tooltip {...tip} formatter={(v: number) => [v.toLocaleString(), "Active patients"]} />
        <Area type="monotone" dataKey="value" stroke="#22D3EE" fill={`url(#${gradId})`} strokeWidth={2.2} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
};
