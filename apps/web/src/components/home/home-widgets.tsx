"use client";

import { ArrowUpRight, Gauge, Mountain, PlaneLanding, Siren } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { useHubSample } from "@/components/analytics/hub-analytics";
import { useApi } from "@/hooks/use-api";
import { EMERGENCY_SQUAWKS } from "@/lib/aircraft";
import { usePreferences } from "@/lib/preferences";
import type { AirportSummary, AnalyticsSummary, FeedStatus } from "@/lib/types";
import { formatAltitude, formatNumber, formatSpeed, formatUtcDateTime } from "@/lib/units";

export const MapPreview = dynamic(() => import("./map-preview"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-2" aria-hidden />,
});

export function LiveStats() {
  const { data, error, loading } = useApi<{ status: FeedStatus; summary: AnalyticsSummary | null }>(
    "/api/v1/analytics/summary",
    undefined,
    60_000,
  );
  const globalMissing = Boolean(data) && !data?.summary;
  const hub = useHubSample(globalMissing);
  const sample = hub.data?.sample ?? null;
  const totals = data?.summary?.totals ?? sample?.summary.totals;
  const items =
    sample && !data?.summary
      ? [
          { label: `Aircraft near ${sample.hubs.length} major hubs`, value: totals?.tracked },
          { label: "Airborne in those areas", value: totals?.airborne },
          { label: "Hub areas sampled", value: sample.hubs.filter((h) => h.aircraft !== null).length },
          { label: "Airlines in the air", value: totals?.airlines },
        ]
      : [
          { label: "Aircraft tracked", value: totals?.tracked },
          { label: "Airborne now", value: totals?.airborne },
          { label: "Countries of registration", value: totals?.countries },
          { label: "Airlines in the air", value: totals?.airlines },
        ];
  return (
    <section aria-labelledby="live-stats" className="border-y border-border bg-bg-elevated/60">
      <h2 id="live-stats" className="sr-only">
        Global air traffic right now
      </h2>
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px bg-border md:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="bg-bg-elevated px-4 py-6 sm:px-6 lg:px-8">
            <p className="text-xs text-subtle">{item.label}</p>
            {(loading && !data) || (globalMissing && hub.loading && !sample) ? (
              <Skeleton className="mt-2 h-8 w-24" />
            ) : (
              <p className="tabular mt-1 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
                {item.value === undefined ? "—" : formatNumber(item.value)}
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="mx-auto max-w-7xl px-4 py-2 text-[11px] text-subtle sm:px-6 lg:px-8">
        {error && !data
          ? "Live statistics are temporarily unavailable."
          : data?.summary
            ? `Computed from the OpenSky Network snapshot of ${formatUtcDateTime(data.summary.data_time)}${data.summary.is_demo ? " (demonstration data)" : ""}.`
            : sample
              ? `Live aircraft within ${sample.radius_nm} NM of ${sample.hubs.length} major hubs, sampled ${formatUtcDateTime(sample.data_time)} from adsb.lol (ODbL). The worldwide feed is unavailable on this server.`
              : "Waiting for the first data snapshot."}
      </p>
    </section>
  );
}

interface Highlight {
  icao24: string;
  callsign: string | null;
  origin_country: string | null;
  altitude: number | null;
  velocity: number | null;
  squawk: string | null;
}

interface HighlightsResponse {
  status: FeedStatus;
  highlights: {
    data_time: number;
    radius_km: number;
    fastest: Highlight[];
    highest: Highlight[];
    emergencies: Highlight[];
    busiest_airports: (AirportSummary & { aircraft: number; on_ground: number })[];
  } | null;
}

function AircraftLink({ aircraft, detail }: { aircraft: Highlight; detail: string }) {
  return (
    <Link
      href={`/map?ac=${aircraft.icao24}`}
      className="group flex items-center justify-between gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-surface-hover"
    >
      <span className="min-w-0">
        <span className="block font-medium text-fg">
          {aircraft.callsign ?? aircraft.icao24.toUpperCase()}
        </span>
        <span className="block truncate text-xs text-subtle">
          {aircraft.origin_country ?? "Country of registration unavailable"}
        </span>
      </span>
      <span className="tabular shrink-0 text-[13px] text-muted group-hover:text-fg">{detail}</span>
    </Link>
  );
}

export function Highlights() {
  const { units } = usePreferences();
  const { data, error, loading } = useApi<HighlightsResponse>(
    "/api/v1/analytics/highlights",
    undefined,
    120_000,
  );
  const hubFallback = Boolean(data) && !data?.highlights;
  const hub = useHubSample(hubFallback);
  const h = data?.highlights ?? hub.data?.sample?.highlights ?? null;
  const fromHubs = !data?.highlights && Boolean(hub.data?.sample);

  if (error && !data) {
    return (
      <ErrorState title="Highlights unavailable" message="Live traffic data could not be loaded right now." />
    );
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="rounded-lg border border-border bg-surface">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
            <PlaneLanding className="size-4 text-cyan" aria-hidden /> Busiest airports right now
          </h3>
          <span className="text-[11px] text-subtle">Aircraft within {h?.radius_km ?? 40} km</span>
        </div>
        {loading && !h ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : h && h.busiest_airports.length ? (
          <ol className="divide-y divide-border">
            {h.busiest_airports.slice(0, 8).map((airport, index) => (
              <li key={airport.ident}>
                <Link
                  href={`/airports/${airport.code}`}
                  className="flex items-center gap-4 px-4 py-2.5 transition-colors hover:bg-surface-hover"
                >
                  <span className="tabular w-4 text-xs text-subtle">{index + 1}</span>
                  <span className="w-12 font-mono text-sm font-semibold text-fg">{airport.code}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
                    {airport.name}
                    <span className="text-subtle"> · {airport.country}</span>
                  </span>
                  <span className="tabular text-sm font-medium text-fg">{airport.aircraft}</span>
                  <ArrowUpRight className="size-3.5 text-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p className="px-4 py-6 text-[13px] text-muted">No airport activity in the current snapshot.</p>
        )}
      </div>

      <div className="grid gap-4">
        <div className="rounded-lg border border-border bg-surface">
          <h3 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold text-fg">
            <Gauge className="size-4 text-accent" aria-hidden /> Fastest ground speed
          </h3>
          <div className="p-1">
            {loading && !h ? (
              <Skeleton className="m-3 h-20" />
            ) : (
              h?.fastest.map((a) => (
                <AircraftLink key={a.icao24} aircraft={a} detail={formatSpeed(a.velocity, units.speed)} />
              ))
            )}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface">
          <h3 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold text-fg">
            <Mountain className="size-4 text-accent" aria-hidden /> Highest altitude
          </h3>
          <div className="p-1">
            {loading && !h ? (
              <Skeleton className="m-3 h-20" />
            ) : (
              h?.highest.map((a) => (
                <AircraftLink
                  key={a.icao24}
                  aircraft={a}
                  detail={formatAltitude(a.altitude, units.altitude)}
                />
              ))
            )}
          </div>
        </div>
        {h && h.emergencies.length > 0 && (
          <div className="rounded-lg border border-danger/40 bg-danger/5">
            <h3 className="flex items-center gap-2 border-b border-danger/30 px-4 py-3 text-sm font-semibold text-fg">
              <Siren className="size-4 text-danger" aria-hidden /> Emergency squawks
            </h3>
            <div className="p-1">
              {h.emergencies.map((a) => (
                <AircraftLink
                  key={a.icao24}
                  aircraft={a}
                  detail={`${a.squawk} · ${EMERGENCY_SQUAWKS[a.squawk ?? ""] ?? ""}`}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      {h && (
        <p className="text-[11px] text-subtle lg:col-span-2">
          <Badge>Source</Badge>{" "}
          {fromHubs
            ? `Live aircraft within 250 NM of major hubs from adsb.lol (ODbL), sampled ${formatUtcDateTime(h.data_time)}; rankings cover those areas only.`
            : `OpenSky Network snapshot of ${formatUtcDateTime(h.data_time)}.`}{" "}
          Implausible transponder values are excluded from the speed and altitude rankings.
        </p>
      )}
    </div>
  );
}
