"use client";

import { useId, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { formatNumber } from "@/lib/units";

const AXIS_TICK = { fill: "var(--text-subtle)", fontSize: 11 };

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: Partial<TooltipContentProps<number, string>> & { unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-panel">
      <p className="mb-1 font-medium text-fg">{label}</p>
      {payload.map((entry) => (
        <p key={String(entry.dataKey)} className="flex items-center gap-2 text-muted">
          <span className="size-2 rounded-full" style={{ background: entry.color }} aria-hidden />
          {entry.name}:{" "}
          <span className="tabular font-medium text-fg">{formatNumber(entry.value as number)}</span>
          {unit ? ` ${unit}` : ""}
        </p>
      ))}
    </div>
  );
}

/** Card wrapper with an accessible data-table alternative for every chart. */
export function ChartCard({
  title,
  description,
  table,
  children,
  className,
}: {
  title: string;
  description?: string;
  table: { columns: string[]; rows: (string | number)[][] };
  children: React.ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <section aria-labelledby={id} className={`rounded-lg border border-border bg-surface ${className ?? ""}`}>
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 id={id} className="text-sm font-semibold text-fg">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-xs text-subtle">{description}</p>}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
          className="shrink-0 rounded px-2 py-1 text-xs text-muted hover:bg-surface-hover hover:text-fg"
        >
          {showTable ? "Show chart" : "View table"}
        </button>
      </header>
      <div className="p-4">
        {showTable ? (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-xs text-subtle">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c} scope="col" className="pb-2 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i} className="border-t border-border">
                    {row.map((cell, j) => (
                      <td key={j} className="tabular py-1.5 text-muted">
                        {typeof cell === "number" ? formatNumber(cell) : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

export function VerticalBars({
  data,
  xKey,
  yKey,
  name,
  height = 240,
}: {
  data: Record<string, string | number>[];
  xKey: string;
  yKey: string;
  name: string;
  height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap={2}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis
          dataKey={xKey}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: "var(--border)" }}
          interval={0}
        />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={(v) => formatNumber(v)} />
        <Tooltip cursor={{ fill: "var(--surface-hover)" }} content={<ChartTooltip />} />
        <Bar dataKey={yKey} name={name} fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={56} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({
  data,
  labelKey,
  valueKey,
  name,
}: {
  data: Record<string, string | number>[];
  labelKey: string;
  valueKey: string;
  name: string;
}) {
  const height = Math.max(120, data.length * 26 + 20);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 0, right: 16, bottom: 0, left: 0 }}
        barCategoryGap={2}
      >
        <CartesianGrid horizontal={false} stroke="var(--grid)" />
        <XAxis
          type="number"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => formatNumber(v)}
        />
        <YAxis
          type="category"
          dataKey={labelKey}
          tick={{ ...AXIS_TICK, fill: "var(--text-muted)" }}
          tickLine={false}
          axisLine={false}
          width={130}
        />
        <Tooltip cursor={{ fill: "var(--surface-hover)" }} content={<ChartTooltip />} />
        <Bar dataKey={valueKey} name={name} fill="var(--series-1)" radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendChart({ data }: { data: { label: string; airborne: number; on_ground: number }[] }) {
  return (
    <div>
      <ul className="mb-3 flex gap-4 text-xs text-muted" aria-label="Legend">
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-[var(--series-1)]" aria-hidden /> Airborne
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-[var(--series-2)]" aria-hidden /> On ground
        </li>
      </ul>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -6 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            minTickGap={32}
          />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={(v) => formatNumber(v)} />
          <Tooltip cursor={{ stroke: "var(--border-strong)" }} content={<ChartTooltip unit="aircraft" />} />
          <Line
            type="monotone"
            dataKey="airborne"
            name="Airborne"
            stroke="var(--series-1)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
          />
          <Line
            type="monotone"
            dataKey="on_ground"
            name="On ground"
            stroke="var(--series-2)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
