"use client";

import { Info } from "lucide-react";
import { useMemo } from "react";
import { Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { AnalyticsSummary, AirportSummary, TrendPoint } from "@/lib/types";
import { formatNumber, formatUtcDateTime } from "@/lib/units";
import { ChartCard, HorizontalBars, TrendChart, VerticalBars } from "./charts";

export interface HubSample {
  sampled_at: number;
  data_time: number;
  interval_minutes: number;
  radius_nm: number;
  complete: boolean;
  hubs: { name: string; code: string; aircraft: number | null; airborne: number | null }[];
  summary: AnalyticsSummary;
  highlights: {
    fastest: {
      icao24: string;
      callsign: string | null;
      origin_country: string | null;
      altitude: number | null;
      velocity: number | null;
      squawk: string | null;
    }[];
    highest: {
      icao24: string;
      callsign: string | null;
      origin_country: string | null;
      altitude: number | null;
      velocity: number | null;
      squawk: string | null;
    }[];
    emergencies: {
      icao24: string;
      callsign: string | null;
      origin_country: string | null;
      altitude: number | null;
      velocity: number | null;
      squawk: string | null;
    }[];
    busiest_airports: (AirportSummary & { aircraft: number; on_ground: number })[];
    radius_km: number;
    data_time: number;
  };
  attribution: string;
}

export function useHubSample(enabled = true) {
  return useApi<{ sample: HubSample | null }>(enabled ? "/api/v1/analytics/hubs" : null, undefined, 300_000);
}

export function HubSampleNote({ sample }: { sample: HubSample }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2 text-[12.5px] text-muted">
      <Info className="mt-0.5 size-3.5 shrink-0 text-cyan" aria-hidden />
      <span>
        The worldwide feed is unavailable on this server, so these figures come from live aircraft within{" "}
        {sample.radius_nm} NM of {sample.hubs.length} major hubs, sampled every {sample.interval_minutes}{" "}
        minutes (latest {formatUtcDateTime(sample.data_time)}). Source:{" "}
        <a href="https://adsb.lol" target="_blank" rel="noopener noreferrer" className="underline">
          adsb.lol
        </a>{" "}
        (ODbL). They describe those areas only, not global traffic.
      </span>
    </p>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="bg-surface px-4 py-4">
      <p className="text-xs text-subtle">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold tracking-tight text-fg">{value}</p>
      {detail && <p className="mt-0.5 text-[11px] text-subtle">{detail}</p>}
    </div>
  );
}

/** Analytics built from hub samples, for deployments without the global feed. */
export function HubAnalytics() {
  const { data, error, loading } = useHubSample();
  const history = useApi<{ points: TrendPoint[] }>("/api/v1/analytics/history", {
    hours: 24 * 7,
    source: "adsb.lol-hubs",
  });
  const sample = data?.sample;
  const trend = useMemo(
    () =>
      (history.data?.points ?? []).map((p) => {
        const iso = new Date(p.captured_at).toISOString();
        return {
          label: `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC`,
          airborne: p.airborne,
          on_ground: p.on_ground,
        };
      }),
    [history.data],
  );

  if (loading && !data) return <Skeleton className="h-96 w-full" />;
  if (error && !data) return <ErrorState title="Analytics unavailable" message={error} />;
  if (!sample) {
    return (
      <EmptyState
        title="No traffic sample yet"
        description="Neither the worldwide feed nor a regional sample is available right now. Samples are retried automatically."
      />
    );
  }
  const s = sample.summary;
  const busiest = [...sample.hubs]
    .filter((h) => h.aircraft !== null)
    .sort((a, b) => (b.aircraft ?? 0) - (a.aircraft ?? 0))[0];

  return (
    <div className="space-y-6">
      <HubSampleNote sample={sample} />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Aircraft in sampled areas" value={formatNumber(s.totals.tracked)} />
        <Tile label="Airborne" value={formatNumber(s.totals.airborne)} />
        <Tile label="On ground" value={formatNumber(s.totals.on_ground)} />
        <Tile
          label="Busiest hub area"
          value={busiest ? busiest.code : "—"}
          detail={busiest ? `${busiest.aircraft} aircraft` : undefined}
        />
        <Tile
          label="Average altitude"
          value={s.averages.altitude_ft ? `${formatNumber(s.averages.altitude_ft)} ft` : "—"}
          detail="Airborne aircraft"
        />
        <Tile
          label="Average ground speed"
          value={s.averages.speed_kt ? `${formatNumber(s.averages.speed_kt)} kt` : "—"}
          detail="Airborne aircraft"
        />
      </div>

      <ChartCard
        title="Aircraft around each hub"
        description={`Within ${sample.radius_nm} NM of the airport; areas can overlap`}
        table={{
          columns: ["Hub", "Airport", "Aircraft", "Airborne"],
          rows: sample.hubs.map((h) => [
            h.name,
            h.code,
            h.aircraft ?? "Unavailable",
            h.airborne ?? "Unavailable",
          ]),
        }}
      >
        <HorizontalBars
          data={sample.hubs
            .filter((h) => h.aircraft !== null)
            .map((h) => ({ hub: `${h.name} (${h.code})`, count: h.aircraft ?? 0 }))}
          labelKey="hub"
          valueKey="count"
          name="Aircraft"
        />
      </ChartCard>

      <ChartCard
        title="Sampled traffic over time"
        description="One point per hub sample collected by this server"
        table={{
          columns: ["Time", "Airborne", "On ground"],
          rows: trend.map((t) => [t.label, t.airborne, t.on_ground]),
        }}
      >
        {trend.length < 2 ? (
          <EmptyState
            title="Not enough samples yet"
            description={`A new sample is taken every ${sample.interval_minutes} minutes; the trend appears after two.`}
          />
        ) : (
          <TrendChart data={trend} />
        )}
      </ChartCard>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ChartCard
          title="Altitude distribution"
          description="Airborne aircraft in sampled areas (feet)"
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
          description="Airborne aircraft in sampled areas (knots)"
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
          title="Busiest airlines in sampled areas"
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
          table={{ columns: ["Phase", "Aircraft"], rows: s.by_phase.map((p) => [p.phase, p.count]) }}
        >
          <HorizontalBars
            data={s.by_phase.map((p) => ({ phase: p.phase, count: p.count }))}
            labelKey="phase"
            valueKey="count"
            name="Aircraft"
          />
        </ChartCard>
      </div>
    </div>
  );
}
