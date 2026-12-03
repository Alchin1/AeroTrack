"use client";

import { clsx } from "clsx";
import { ArrowDownRight, ArrowUpRight, CloudSun, Info, Radar } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FeedStatusBadge } from "@/components/map/feed-status";
import { Badge, Button, Panel, Select, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { altitudeOf } from "@/lib/aircraft";
import { ApiError, apiGet } from "@/lib/api";
import { usePreferences } from "@/lib/preferences";
import type {
  AirportFlights,
  AirportTraffic,
  AirportWeather,
  CoverageAssessment,
  PlatformStatus,
  TrafficActivity,
} from "@/lib/types";
import {
  formatAltitude,
  formatDistance,
  formatNumber,
  formatSpeed,
  formatTemperature,
  formatUtcDateTime,
  formatUtcTime,
} from "@/lib/units";

const TrafficMap = dynamic(() => import("@/components/map/traffic-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-2" aria-hidden />,
});

const ACTIVITY: Record<TrafficActivity, { label: string; tone: "accent" | "cyan" | "neutral" | "success" }> =
  {
    approaching: { label: "Approaching", tone: "cyan" },
    departing: { label: "Departing", tone: "success" },
    on_ground: { label: "On ground", tone: "neutral" },
    nearby: { label: "Nearby", tone: "accent" },
  };

const FLIGHT_CATEGORY: Record<string, string> = {
  VFR: "Visual flight rules",
  MVFR: "Marginal VFR",
  IFR: "Instrument flight rules",
  LIFR: "Low IFR",
};

export function AirportWeatherCard({ code }: { code: string }) {
  const { units } = usePreferences();
  const { data, error, loading } = useApi<AirportWeather>(
    `/api/v1/airports/${code}/weather`,
    undefined,
    300_000,
  );
  const metar = data?.metar;
  return (
    <Panel>
      <h2 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold text-fg">
        <CloudSun className="size-4 text-cyan" aria-hidden /> Weather
      </h2>
      <div className="space-y-3 p-4 text-[13px]">
        {loading && !data ? (
          <Skeleton className="h-28 w-full" />
        ) : error && !data ? (
          <p className="text-muted">Weather data is temporarily unavailable.</p>
        ) : !metar ? (
          <p className="text-muted">No current METAR is published for {data?.station}.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {metar.flight_category && (
                <Badge tone={metar.flight_category === "VFR" ? "success" : "warning"}>
                  {metar.flight_category}
                </Badge>
              )}
              <span className="text-subtle">
                {metar.flight_category ? FLIGHT_CATEGORY[metar.flight_category] : ""}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <dt className="text-xs text-subtle">Temperature</dt>
                <dd className="tabular text-fg">
                  {formatTemperature(metar.temperature_c, units.temperature)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Dew point</dt>
                <dd className="tabular text-fg">{formatTemperature(metar.dewpoint_c, units.temperature)}</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Wind</dt>
                <dd className="tabular text-fg">
                  {metar.wind_direction_deg === "VRB" ? "Variable" : `${metar.wind_direction_deg ?? "—"}°`} at{" "}
                  {metar.wind_speed_kt ?? "—"} kt{metar.wind_gust_kt ? `, gusting ${metar.wind_gust_kt}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Visibility</dt>
                <dd className="tabular text-fg">{metar.visibility ?? "—"} sm</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Pressure</dt>
                <dd className="tabular text-fg">
                  {metar.altimeter_hpa ? `${Math.round(metar.altimeter_hpa)} hPa` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Clouds</dt>
                <dd className="text-fg">
                  {metar.clouds.length
                    ? metar.clouds
                        .map((c) => `${c.cover}${c.base ? ` ${c.base.toLocaleString()} ft` : ""}`)
                        .join(", ")
                    : "None reported"}
                </dd>
              </div>
            </dl>
            <div>
              <p className="mb-1 text-xs text-subtle">
                METAR · observed {metar.observed_epoch ? formatUtcDateTime(metar.observed_epoch) : "—"}
              </p>
              <p className="rounded bg-surface-2 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed break-words text-muted">
                {metar.raw}
              </p>
            </div>
            {data?.taf?.raw && (
              <details className="group">
                <summary className="cursor-pointer text-xs text-subtle hover:text-muted">
                  Terminal forecast (TAF)
                </summary>
                <p className="mt-1 rounded bg-surface-2 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap text-muted">
                  {data.taf.raw}
                </p>
              </details>
            )}
          </>
        )}
        <p className="text-[11px] text-subtle">
          Source: NOAA Aviation Weather Center. Not for flight planning.
        </p>
      </div>
    </Panel>
  );
}

export function AirportTrafficSection({
  code,
  name,
  lat,
  lon,
}: {
  code: string;
  name: string;
  lat: number;
  lon: number;
}) {
  const { units } = usePreferences();
  const [radius, setRadius] = useState(60);
  const { data, error, loading, reload } = useApi<AirportTraffic>(
    `/api/v1/airports/${code}/traffic`,
    { radius_km: radius, limit: 150 },
    45_000,
  );
  const counts = (data?.items ?? []).reduce<Record<string, number>>((acc, item) => {
    acc[item.activity] = (acc[item.activity] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <section aria-labelledby="traffic-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="traffic-heading" className="flex items-center gap-2 text-lg font-semibold text-fg">
          <Radar className="size-5 text-cyan" aria-hidden /> Live traffic nearby
        </h2>
        <div className="flex items-center gap-2">
          <label htmlFor="radius" className="text-[13px] text-muted">
            Radius
          </label>
          <Select
            id="radius"
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
            className="h-8 w-28"
          >
            {[25, 60, 100, 200].map((r) => (
              <option key={r} value={r}>
                {formatDistance(r, units.distance)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="h-[380px] overflow-hidden rounded-lg border border-border">
        <TrafficMap
          center={[lon, lat]}
          zoom={radius > 100 ? 7 : 8.3}
          aircraft={data?.items ?? []}
          marker={{ code, name }}
          label={`Aircraft near ${name}`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FeedStatusBadge status={data?.status ?? null} error={error} />
        {data?.coverage && data.coverage.level !== "unavailable" && (
          <Badge tone={data.coverage.level === "good" ? "success" : "warning"}>
            Coverage{" "}
            {data.coverage.level === "good" ? "good" : data.coverage.level === "limited" ? "limited" : "none"}
          </Badge>
        )}
        {(["approaching", "departing", "on_ground", "nearby"] as const).map((activity) => (
          <Badge key={activity} tone={ACTIVITY[activity].tone}>
            {ACTIVITY[activity].label} {counts[activity] ?? 0}
          </Badge>
        ))}
      </div>
      {data?.coverage && (
        <p
          className={clsx(
            "rounded-md border px-3 py-2 text-[12.5px]",
            data.coverage.level === "good"
              ? "border-border bg-surface text-muted"
              : "border-warning/40 bg-warning/10 text-fg",
          )}
        >
          <span className="font-medium">
            {formatNumber(data.count)} aircraft within {formatDistance(radius, units.distance)} of the airport
            · {formatNumber(data.coverage.regional_aircraft)} within {data.coverage.radius_nm} NM (regional).
          </span>{" "}
          {data.coverage.message}
        </p>
      )}
      {error && !data ? (
        <ErrorState
          title="Live traffic unavailable"
          message={error}
          action={
            <Button size="sm" variant="secondary" onClick={reload}>
              Retry
            </Button>
          }
        />
      ) : loading && !data ? (
        <Skeleton className="h-48 w-full" />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title={
            data.coverage && data.coverage.level !== "good"
              ? "No aircraft visible — likely a coverage gap"
              : "No tracked aircraft nearby"
          }
          description={
            data.coverage && data.coverage.level !== "good"
              ? "Volunteer ADS-B receivers are sparse around this airport, so aircraft may be flying here without appearing. Try a larger radius or another airport."
              : `No aircraft were reported within ${formatDistance(radius, units.distance)} in the latest data.`
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Flight
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Activity
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Altitude
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Speed
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Distance
                </th>
              </tr>
            </thead>
            <tbody>
              {data?.items.slice(0, 40).map((a) => (
                <tr
                  key={a.icao24}
                  className="border-b border-border bg-surface last:border-0 hover:bg-surface-hover"
                >
                  <td className="px-4 py-2.5">
                    <Link href={`/map?ac=${a.icao24}`} className="font-medium text-fg hover:text-accent">
                      {a.callsign ?? a.icao24.toUpperCase()}
                    </Link>
                    <span className="block text-xs text-subtle">
                      {a.origin_country ?? "Unknown registry"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={ACTIVITY[a.activity].tone}>
                      {a.activity === "approaching" && <ArrowDownRight className="size-3" aria-hidden />}
                      {a.activity === "departing" && <ArrowUpRight className="size-3" aria-hidden />}
                      {ACTIVITY[a.activity].label}
                    </Badge>
                  </td>
                  <td className="tabular px-4 py-2.5 text-muted">
                    {a.on_ground ? "Ground" : formatAltitude(altitudeOf(a), units.altitude)}
                  </td>
                  <td className="tabular px-4 py-2.5 text-muted">{formatSpeed(a.velocity, units.speed)}</td>
                  <td className="tabular px-4 py-2.5 text-muted">
                    {formatDistance(a.distance_km, units.distance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex items-start gap-1.5 text-[11px] text-subtle">
        <Info className="mt-px size-3 shrink-0" aria-hidden />
        {data?.status.source === "adsb.lol" ? "Live positions from adsb.lol (ODbL). " : ""}Activity is
        inferred from altitude, vertical rate and heading relative to the airport. It is not taken from flight
        plans.
      </p>
    </section>
  );
}

export function AirportFlightsSection({
  code,
  schedulesPending = false,
}: {
  code: string;
  schedulesPending?: boolean;
}) {
  const [state, setState] = useState<{
    data: AirportFlights | null;
    error: string | null;
    unsupported: boolean;
  }>({ data: null, error: null, unsupported: false });
  const [tab, setTab] = useState<"arrivals" | "departures">("arrivals");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    apiGet<AirportFlights>(`/api/v1/airports/${code}/flights`, undefined, { signal: controller.signal })
      .then((data) => setState({ data, error: null, unsupported: false }))
      .catch((e: unknown) => {
        if (e instanceof DOMException) return;
        setState({
          data: null,
          error: e instanceof Error ? e.message : "Unavailable",
          unsupported: e instanceof ApiError && e.status === 501,
        });
      })
      .finally(() => !controller.signal.aborted && setLoaded(true));
    return () => controller.abort();
  }, [code]);

  const flights = state.data?.[tab] ?? [];
  return (
    <section aria-labelledby="flights-heading" className="space-y-3">
      <h2 id="flights-heading" className="text-lg font-semibold text-fg">
        {state.unsupported ? "Live arrivals and departures" : "Arrivals and departures"}
      </h2>
      {!loaded ? (
        <Skeleton className="h-32 w-full" />
      ) : state.unsupported ? (
        <div className="space-y-3">
          <LiveFlightsBoard code={code} />
          <p className="text-[11px] text-subtle">
            {schedulesPending
              ? "Full schedules from a third-party provider will appear here once the provider confirms that public display is permitted."
              : "Full schedules are not configured on this deployment."}{" "}
            The board above shows only tracked flights; no estimated schedule is shown.
          </p>
        </div>
      ) : state.error ? (
        <ErrorState title="Flight history unavailable" message={state.error} />
      ) : (
        <>
          <div role="tablist" aria-label="Flight direction" className="flex gap-1">
            {(["arrivals", "departures"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                type="button"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={clsx(
                  "rounded-md px-3 py-1.5 text-[13px] font-medium capitalize",
                  tab === t ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
                )}
              >
                {t} ({state.data?.[t].length ?? 0})
              </button>
            ))}
          </div>
          {flights.length === 0 ? (
            <EmptyState
              title={`No recorded ${tab}`}
              description="OpenSky publishes flights in batches; recent flights may not appear yet."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[560px] text-left text-[13px]">
                <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Callsign
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      {tab === "arrivals" ? "From" : "To"}
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      First seen
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Last seen
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {flights.slice(0, 60).map((f, i) => {
                    const other = tab === "arrivals" ? f.departure_airport : f.arrival_airport;
                    return (
                      <tr
                        key={`${f.icao24}-${f.first_seen}-${i}`}
                        className="border-b border-border bg-surface last:border-0"
                      >
                        <td className="px-4 py-2.5 font-medium text-fg">
                          {f.callsign ?? f.icao24?.toUpperCase() ?? "—"}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-muted">
                          {other ? (
                            <Link href={`/airports/${other}`} className="hover:text-accent">
                              {other}
                            </Link>
                          ) : (
                            "Unknown"
                          )}
                        </td>
                        <td className="tabular px-4 py-2.5 text-muted">{formatUtcTime(f.first_seen)}</td>
                        <td className="tabular px-4 py-2.5 text-muted">{formatUtcTime(f.last_seen)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[11px] text-subtle">{state.data?.source}. Times in UTC.</p>
        </>
      )}
    </section>
  );
}

interface ScheduleRow {
  flight_iata: string | null;
  flight_icao: string | null;
  airline_iata: string | null;
  dep_iata: string | null;
  arr_iata: string | null;
  dep_time: string | null;
  dep_estimated: string | null;
  dep_actual: string | null;
  arr_time: string | null;
  arr_estimated: string | null;
  arr_actual: string | null;
  dep_terminal: string | null;
  dep_gate: string | null;
  arr_terminal: string | null;
  arr_gate: string | null;
  status: string | null;
  dep_delayed: number | null;
  arr_delayed: number | null;
  cs_flight_iata?: string | null;
  codeshares?: string[];
}

interface ScheduleResponse {
  direction: "departures" | "arrivals";
  flights: ScheduleRow[];
  fetched_at: number;
  cache_state: "fresh" | "stale";
  note?: string;
  time_zone_note: string;
  source: string;
  source_url: string;
}

const STATUS_TONE: Record<string, "neutral" | "accent" | "success" | "danger"> = {
  scheduled: "neutral",
  active: "accent",
  landed: "success",
  cancelled: "danger",
};

const clock = (value: string | null) => (value ? value.slice(11, 16) : null);

type ScheduleAvailability = "loading" | "enabled" | "pending" | "unconfigured";

/**
 * Scheduled flights from AirLabs. Each direction is loaded only when a visitor asks
 * for it, so page views and crawlers never spend the provider's monthly quota.
 */
export function AirportSchedules({ code }: { code: string }) {
  const status = useApi<PlatformStatus>("/api/v1/status");
  const availability: ScheduleAvailability = !status.data
    ? status.error
      ? "unconfigured"
      : "loading"
    : status.data.capabilities.airport_schedules
      ? "enabled"
      : status.data.capabilities.airport_schedules_pending
        ? "pending"
        : "unconfigured";
  const [tab, setTab] = useState<"departures" | "arrivals">("departures");
  const [results, setResults] = useState<Partial<Record<"departures" | "arrivals", ScheduleResponse>>>({});
  const [loadingTab, setLoadingTab] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(direction: "departures" | "arrivals") {
    setLoadingTab(direction);
    setError(null);
    try {
      const data = await apiGet<ScheduleResponse>(`/api/v1/airports/${code}/schedule`, { direction });
      setResults((r) => ({ ...r, [direction]: data }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Flight schedules are unavailable right now.");
    } finally {
      setLoadingTab(null);
    }
  }

  if (availability === "loading") return <Skeleton className="h-32 w-full" />;
  if (availability !== "enabled")
    return <AirportFlightsSection code={code} schedulesPending={availability === "pending"} />;

  const current = results[tab];
  const departures = tab === "departures";
  const rows = current?.flights ?? [];
  return (
    <section aria-labelledby="schedule-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="schedule-heading" className="text-lg font-semibold text-fg">
          Departures and arrivals
        </h2>
        <div role="tablist" aria-label="Flight direction" className="flex gap-1">
          {(["departures", "arrivals"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={clsx(
                "rounded-md px-3 py-1.5 text-[13px] font-medium capitalize",
                tab === t ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
              )}
            >
              {t}
              {results[t] ? ` (${results[t]!.flights.length})` : ""}
            </button>
          ))}
        </div>
      </div>
      {!current ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-8 text-center">
          <p className="max-w-md text-[13px] text-muted">
            Scheduled {tab} for roughly the next 10 hours, with status, delays, terminals and gates where
            available. Loaded on request to respect the provider&apos;s free quota.
          </p>
          <Button size="sm" onClick={() => load(tab)} disabled={loadingTab !== null}>
            {loadingTab === tab ? "Loading…" : `Show ${tab}`}
          </Button>
          {error && (
            <p role="alert" className="text-[12.5px] text-danger">
              {error}
            </p>
          )}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={`No scheduled ${tab} returned`}
          description="The schedule source lists no flights for this airport in the next few hours."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Flight
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  {departures ? "To" : "From"}
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Scheduled
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Expected / actual
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Terminal · gate
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((f, i) => {
                const other = departures ? f.arr_iata : f.dep_iata;
                const scheduled = clock(departures ? f.dep_time : f.arr_time);
                const latest = clock(
                  departures ? (f.dep_actual ?? f.dep_estimated) : (f.arr_actual ?? f.arr_estimated),
                );
                const terminal = departures ? f.dep_terminal : f.arr_terminal;
                const gate = departures ? f.dep_gate : f.arr_gate;
                const delay = departures ? f.dep_delayed : f.arr_delayed;
                return (
                  <tr
                    key={`${f.flight_iata ?? f.flight_icao}-${i}`}
                    className="border-b border-border bg-surface last:border-0"
                  >
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-fg">{f.flight_iata ?? f.flight_icao ?? "—"}</span>
                      {f.cs_flight_iata ? (
                        <span className="block text-[11px] text-subtle">Operated as {f.cs_flight_iata}</span>
                      ) : f.codeshares && f.codeshares.length > 0 ? (
                        <span className="block text-[11px] text-subtle" title={f.codeshares.join(", ")}>
                          Also sold as {f.codeshares.slice(0, 3).join(", ")}
                          {f.codeshares.length > 3 ? ` +${f.codeshares.length - 3}` : ""}
                        </span>
                      ) : f.airline_iata ? (
                        <span className="block text-[11px] text-subtle">Airline {f.airline_iata}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-muted">
                      {other ? (
                        <Link href={`/airports/${other}`} className="hover:text-accent">
                          {other}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="tabular px-4 py-2.5 text-muted">{scheduled ?? "—"}</td>
                    <td className="tabular px-4 py-2.5 text-muted">
                      {latest ?? "—"}
                      {delay ? <span className="ml-1 text-warning">+{delay} min</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-muted">
                      {[terminal, gate].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      {f.status ? (
                        <Badge tone={STATUS_TONE[f.status] ?? "neutral"}>{f.status}</Badge>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {current && (
        <p className="text-[11px] text-subtle">
          Source:{" "}
          <a href={current.source_url} target="_blank" rel="noopener noreferrer" className="underline">
            {current.source}
          </a>{" "}
          · updated {formatUtcDateTime(current.fetched_at)}
          {current.cache_state === "stale"
            ? ` (cached — ${current.note ?? "refresh unavailable"})`
            : ""}. {current.time_zone_note} Fields the source does not provide are shown as “—”.
        </p>
      )}
    </section>
  );
}

interface LiveFlight {
  icao24: string;
  callsign: string | null;
  airline: string | null;
  baro_altitude: number | null;
  geo_altitude: number | null;
  velocity: number | null;
  on_ground: boolean;
  distance_km: number;
  phase: string;
  route: string[];
  other_airport: { code: string; icao: string; name: string | null; municipality: string | null };
}

interface LiveFlightsResponse {
  inbound: LiveFlight[];
  outbound: LiveFlight[];
  excluded_implausible: number;
  airline_aircraft_considered: number;
  coverage: CoverageAssessment;
  status: { state: string; data_time: number | null; source?: string };
  route_source: string;
  position_source: string | null;
}

/** Tracked aircraft whose filed (CC0) route starts or ends at this airport. */
export function LiveFlightsBoard({ code }: { code: string }) {
  const { units } = usePreferences();
  const { data, error, loading } = useApi<LiveFlightsResponse>(
    `/api/v1/airports/${code}/live-flights`,
    undefined,
    90_000,
  );
  const [tab, setTab] = useState<"inbound" | "outbound">("inbound");

  if (loading && !data) return <Skeleton className="h-40 w-full" />;
  if (error && !data) return <ErrorState title="Live flights unavailable" message={error} />;
  if (!data) return null;

  const rows = data[tab];
  const total = data.inbound.length + data.outbound.length;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">
        Aircraft tracked right now whose filed route {tab === "inbound" ? "ends" : "starts"} here. This is
        live traffic, not a complete schedule.
      </p>
      <div role="tablist" aria-label="Direction" className="flex gap-1">
        {(["inbound", "outbound"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={clsx(
              "rounded-md px-3 py-1.5 text-[13px] font-medium",
              tab === t ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
            )}
          >
            {t === "inbound" ? "Arriving" : "Departed"} ({data[t].length})
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title={
            total === 0 && data.coverage.level !== "good"
              ? "No tracked flights — likely a coverage gap"
              : `No tracked ${tab === "inbound" ? "arrivals" : "departures"} right now`
          }
          description={
            total === 0 && data.coverage.level !== "good"
              ? data.coverage.message
              : "No tracked aircraft with a matching filed route are within about 250 NM at the moment."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[620px] text-left text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Flight
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  {tab === "inbound" ? "From" : "To"}
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Distance from airport
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Altitude
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr
                  key={f.icao24}
                  className="border-b border-border bg-surface last:border-0 hover:bg-surface-hover"
                >
                  <td className="px-4 py-2.5">
                    <Link href={`/map?ac=${f.icao24}`} className="font-medium text-fg hover:text-accent">
                      {f.callsign}
                    </Link>
                    <span className="block text-[11px] text-subtle">
                      {f.airline ?? "Airline unavailable"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/airports/${f.other_airport.code}`}
                      className="font-mono text-fg hover:text-accent"
                    >
                      {f.other_airport.code}
                    </Link>
                    <span className="block text-[11px] text-subtle">
                      {f.other_airport.municipality ?? f.other_airport.name ?? ""}
                    </span>
                  </td>
                  <td className="tabular px-4 py-2.5 text-muted">
                    {formatDistance(f.distance_km, units.distance)}
                  </td>
                  <td className="tabular px-4 py-2.5 text-muted">
                    {f.on_ground
                      ? "On ground"
                      : formatAltitude(f.baro_altitude ?? f.geo_altitude, units.altitude)}
                  </td>
                  <td className="px-4 py-2.5 text-muted capitalize">{f.on_ground ? "On ground" : f.phase}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-subtle">
        Positions: {data.position_source ?? "unavailable"}
        {data.status.data_time ? ` · updated ${formatUtcDateTime(data.status.data_time)}` : ""}. Routes:{" "}
        <a
          href="https://github.com/vradarserver/standing-data"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Virtual Radar Server standing data
        </a>{" "}
        (CC0); filed routes can differ from the flight actually operated
        {data.excluded_implausible
          ? `, so ${data.excluded_implausible} flight(s) whose heading contradicts their route were left out`
          : ""}
        .
      </p>
    </div>
  );
}
