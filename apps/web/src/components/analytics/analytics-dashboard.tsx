"use client";

import { clsx } from "clsx";
import { Map as MapIcon, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { FeedStatusBadge } from "@/components/map/feed-status";
import { Button, buttonClasses, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { AnalyticsSummary, FeedStatus, FlightPhase, TrendPoint } from "@/lib/types";
import { formatNumber, formatUtcDateTime } from "@/lib/units";
import { ChartCard, HorizontalBars, TrendChart, VerticalBars } from "./charts";

const PHASE_LABELS: Record<FlightPhase, string> = {
  level: "Level flight",
  climbing: "Climbing",
  descending: "Descending",
  ground: "On ground",
  unknown: "Unknown",
};

const RANGES = [
  { hours: 6, label: "6 h" },
  { hours: 24, label: "24 h" },
  { hours: 24 * 7, label: "7 days" },
];

function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="bg-surface px-4 py-4">
      <p className="text-xs text-subtle">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold tracking-tight text-fg">{value}</p>
      {detail && <p className="mt-0.5 text-[11px] text-subtle">{detail}</p>}
    </div>
  );
}

export function AnalyticsDashboard() {
  const [hours, setHours] = useState(24);
  const summary = useApi<{ status: FeedStatus; summary: AnalyticsSummary | null }>(
    "/api/v1/analytics/summary",
    undefined,
    60_000,
  );
  const history = useApi<{ points: TrendPoint[]; note: string }>(
    "/api/v1/analytics/history",
    { hours },
    120_000,
  );
  const s = summary.data?.summary;

  const trend = useMemo(
    () =>
      (history.data?.points ?? []).map((p) => {
        const d = new Date(p.captured_at);
        const label =
          hours > 24
            ? `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)}`
            : d.toISOString().slice(11, 16);
        return { label: `${label} UTC`, airborne: p.airborne, on_ground: p.on_ground };
      }),
    [history.data, hours],
  );

  if (summary.error && !summary.data) {
    return (
      <ErrorState
        title="Analytics unavailable"
        message={summary.error}
        action={
          <Button variant="secondary" size="sm" onClick={summary.reload}>
            Try again
          </Button>
        }
      />
    );
  }
  if (summary.loading && !summary.data) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }
  if (!s) {
    return (
      <EmptyState
        title="No traffic snapshot yet"
        description="Analytics appear once the server has received its first snapshot from the data provider."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <FeedStatusBadge status={summary.data?.status ?? null} error={summary.error} />
          <span className="text-xs text-subtle">
            Snapshot {formatUtcDateTime(s.data_time)} · {s.is_demo ? "demonstration data" : "OpenSky Network"}
          </span>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={summary.reload}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </Button>
          <Link href="/map" className={buttonClasses("secondary", "sm")}>
            <MapIcon className="size-3.5" aria-hidden /> Density heatmap
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Aircraft tracked" value={formatNumber(s.totals.tracked)} />
        <StatTile
          label="Airborne"
          value={formatNumber(s.totals.airborne)}
          detail={`${Math.round((s.totals.airborne / Math.max(1, s.totals.tracked)) * 100)}% of tracked`}
        />
        <StatTile label="On ground" value={formatNumber(s.totals.on_ground)} />
        <StatTile label="Countries of registration" value={formatNumber(s.totals.countries)} />
        <StatTile
          label="Average altitude"
          value={s.averages.altitude_ft ? `${formatNumber(s.averages.altitude_ft)} ft` : "—"}
          detail="Airborne aircraft"
        />
        <StatTile
          label="Average ground speed"
          value={s.averages.speed_kt ? `${formatNumber(s.averages.speed_kt)} kt` : "—"}
          detail="Airborne aircraft"
        />
      </div>

      <ChartCard
        title="Tracked aircraft over time"
        description={history.data?.note ?? "Snapshots collected by this server."}
        table={{
          columns: ["Time", "Airborne", "On ground"],
          rows: trend.map((t) => [t.label, t.airborne, t.on_ground]),
        }}
      >
        <div className="mb-3 flex gap-1" role="group" aria-label="Time range">
          {RANGES.map((range) => (
            <button
              key={range.hours}
              type="button"
              aria-pressed={hours === range.hours}
              onClick={() => setHours(range.hours)}
              className={clsx(
                "rounded-md px-2.5 py-1 text-xs font-medium",
                hours === range.hours ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
              )}
            >
              {range.label}
            </button>
          ))}
        </div>
        {history.loading && !history.data ? (
          <Skeleton className="h-64 w-full" />
        ) : trend.length < 2 ? (
          <EmptyState
            title="Not enough history yet"
            description="Trends need at least two collected snapshots in this range. History accumulates while the server runs."
          />
        ) : (
          <TrendChart data={trend} />
        )}
      </ChartCard>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ChartCard
          title="Altitude distribution"
          description="Airborne aircraft by barometric altitude (feet)"
          table={{
            columns: ["Altitude", "Aircraft"],
            rows: s.altitude_histogram.map((b) => [b.bin, b.count]),
          }}
        >
          <VerticalBars
            data={s.altitude_histogram.map((b) => ({
              bin: b.bin.replace(" ft", "").replace(/,000/g, "k"),
              count: b.count,
            }))}
            xKey="bin"
            yKey="count"
            name="Aircraft"
          />
        </ChartCard>
        <ChartCard
          title="Ground speed distribution"
          description="Airborne aircraft by ground speed (knots)"
          table={{ columns: ["Speed", "Aircraft"], rows: s.speed_histogram.map((b) => [b.bin, b.count]) }}
        >
          <VerticalBars
            data={s.speed_histogram.map((b) => ({ bin: b.bin.replace(" kt", ""), count: b.count }))}
            xKey="bin"
            yKey="count"
            name="Aircraft"
          />
        </ChartCard>
        <ChartCard
          title="Aircraft by country of registration"
          description="Top 15 countries"
          table={{ columns: ["Country", "Aircraft"], rows: s.by_country.map((c) => [c.country, c.count]) }}
        >
          <HorizontalBars data={s.by_country} labelKey="country" valueKey="count" name="Aircraft" />
        </ChartCard>
        <ChartCard
          title="Regional air traffic"
          description="Approximate geographic regions by aircraft position"
          table={{ columns: ["Region", "Aircraft"], rows: s.by_region.map((r) => [r.region, r.count]) }}
        >
          <HorizontalBars data={s.by_region} labelKey="region" valueKey="count" name="Aircraft" />
        </ChartCard>
        <ChartCard
          title="Busiest airlines in the air"
          description="By ICAO designator in airline-style callsigns"
          table={{
            columns: ["Airline", "ICAO", "Aircraft"],
            rows: s.by_airline.map((a) => [a.name ?? "Unknown", a.icao, a.count]),
          }}
        >
          <HorizontalBars
            data={s.by_airline.map((a) => ({ airline: a.name ?? a.icao, count: a.count }))}
            labelKey="airline"
            valueKey="count"
            name="Aircraft"
          />
        </ChartCard>
        <ChartCard
          title="Flight phase"
          description="From reported vertical rate (±300 ft/min threshold)"
          table={{
            columns: ["Phase", "Aircraft"],
            rows: s.by_phase.map((p) => [PHASE_LABELS[p.phase], p.count]),
          }}
        >
          <HorizontalBars
            data={s.by_phase.map((p) => ({ phase: PHASE_LABELS[p.phase], count: p.count }))}
            labelKey="phase"
            valueKey="count"
            name="Aircraft"
          />
        </ChartCard>
      </div>

      <p className="text-[11px] leading-relaxed text-subtle">
        All figures are computed from aircraft state vectors received from the OpenSky Network. Coverage
        depends on volunteer receivers, so regions with fewer receivers (oceans, parts of Africa and Asia) are
        under-represented. Countries reflect aircraft registration, not airline nationality or location.
      </p>
    </div>
  );
}
