"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { FeedStatusBadge } from "@/components/map/feed-status";
import { Badge, buttonClasses, Input, Select, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { altitudeOf } from "@/lib/aircraft";
import { usePreferences } from "@/lib/preferences";
import type { Aircraft, Airline, FeedStatus } from "@/lib/types";
import { formatAltitude, formatHeading, formatNumber, formatSpeed, formatUtcDateTime } from "@/lib/units";

interface Coverage {
  source: "global" | "hub_sample" | null;
  data_time: number | null;
  radius_nm?: number;
  hubs?: string[];
}

/** Feed status, or a note that counts come from the hub sample (hosted deployments). */
function CoverageStatus({
  status,
  coverage,
  error,
}: {
  status: FeedStatus | null;
  coverage?: Coverage;
  error: string | null;
}) {
  if (coverage?.source !== "hub_sample") return <FeedStatusBadge status={status} error={error} />;
  return (
    <p className="rounded-md border border-border bg-surface px-3 py-1.5 text-[12px] text-muted">
      Live counts cover aircraft within {coverage.radius_nm} NM of {coverage.hubs?.length ?? 0} major hubs (
      {coverage.hubs?.join(", ")}), sampled {formatUtcDateTime(coverage.data_time)} from{" "}
      <a href="https://adsb.lol" target="_blank" rel="noopener noreferrer" className="underline">
        adsb.lol
      </a>
      . The worldwide feed is unavailable on this server.
    </p>
  );
}

export function AirlineDirectory() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"live" | "name">("live");
  const deferred = useDeferredValue(query.trim());
  const { data, error, loading } = useApi<{
    total: number;
    items: Airline[];
    status: FeedStatus;
    coverage?: Coverage;
  }>("/api/v1/airlines", { q: deferred || undefined, sort, limit: 150 }, 120_000);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3">
        <label className="relative block min-w-64 flex-1">
          <span className="sr-only">Search airlines</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Airline name, ICAO or IATA code, radio callsign"
            className="h-10 pl-9"
          />
        </label>
        <div className="w-full sm:w-56">
          <Select
            aria-label="Sort airlines"
            value={sort}
            onChange={(e) => setSort(e.target.value as "live" | "name")}
            className="h-10"
          >
            <option value="live">Most aircraft airborne</option>
            <option value="name">Name (A–Z)</option>
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <CoverageStatus status={data?.status ?? null} coverage={data?.coverage} error={error} />
        {data && <span className="text-[13px] text-muted">{formatNumber(data.total)} active airlines</span>}
      </div>
      {error && !data ? (
        <ErrorState title="Airline directory unavailable" message={error} />
      ) : loading && !data ? (
        <Skeleton className="h-96 w-full" />
      ) : data && data.items.length === 0 ? (
        <EmptyState title="No airlines match" description="Try a different name or code." />
      ) : (
        <ul className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {data?.items.map((airline) => (
            <li key={airline.icao} className="bg-surface">
              <Link
                href={`/airlines/${airline.icao}`}
                className="flex h-full items-center gap-4 px-4 py-3 transition-colors hover:bg-surface-hover"
              >
                <span className="w-12 shrink-0 font-mono text-sm font-semibold text-fg">{airline.icao}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-fg">{airline.name}</span>
                  <span className="block truncate text-xs text-subtle">
                    {[airline.iata, airline.callsign, airline.country].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                <span className="tabular shrink-0 text-right">
                  <span className="block text-sm font-medium text-fg">{airline.live_count ?? 0}</span>
                  <span className="block text-[10px] text-subtle">live</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-subtle">
        Airline designators from OpenFlights (ODbL). Live counts match aircraft whose callsign starts with the
        airline&apos;s ICAO designator; some operators fly under other callsigns.
      </p>
    </div>
  );
}

export function AirlineFleet({ icao }: { icao: string }) {
  const { units } = usePreferences();
  const { data, error, loading } = useApi<{
    airline: Airline;
    live: Aircraft[];
    status: FeedStatus;
    coverage?: Coverage;
  }>(`/api/v1/airlines/${icao}`, undefined, 60_000);
  const airborne = data?.live.filter((a) => !a.on_ground).length ?? 0;
  return (
    <section className="space-y-4" aria-labelledby="fleet-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="fleet-heading" className="text-lg font-semibold text-fg">
          Currently tracked aircraft
        </h2>
        <Link href={`/map?airline=${icao}`} className={buttonClasses("primary", "sm")}>
          Show on live map
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CoverageStatus status={data?.status ?? null} coverage={data?.coverage} error={error} />
        {data && (
          <>
            <Badge tone="accent">{airborne} airborne</Badge>
            <Badge>{data.live.length - airborne} on ground</Badge>
          </>
        )}
      </div>
      {error && !data ? (
        <ErrorState title="Live fleet unavailable" message={error} />
      ) : loading && !data ? (
        <Skeleton className="h-64 w-full" />
      ) : !data || data.live.length === 0 ? (
        <EmptyState
          title="No aircraft currently tracked"
          description={
            data?.coverage?.source === "hub_sample"
              ? "None of this airline's aircraft were within the sampled hub areas. Open the live map and zoom into a region to see its flights there."
              : "No aircraft using this airline's callsign prefix appear in the latest snapshot."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[620px] text-left text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Callsign
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Altitude
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Speed
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Track
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Registered in
                </th>
              </tr>
            </thead>
            <tbody>
              {[...data.live]
                .sort((a, b) => (a.callsign ?? "").localeCompare(b.callsign ?? ""))
                .map((a) => (
                  <tr
                    key={a.icao24}
                    className="border-b border-border bg-surface last:border-0 hover:bg-surface-hover"
                  >
                    <td className="px-4 py-2.5">
                      <Link href={`/map?ac=${a.icao24}`} className="font-medium text-fg hover:text-accent">
                        {a.callsign}
                      </Link>
                      <span className="block font-mono text-[11px] text-subtle">
                        {a.icao24.toUpperCase()}
                      </span>
                    </td>
                    <td className="tabular px-4 py-2.5 text-muted">
                      {a.on_ground ? "On ground" : formatAltitude(altitudeOf(a), units.altitude)}
                    </td>
                    <td className="tabular px-4 py-2.5 text-muted">{formatSpeed(a.velocity, units.speed)}</td>
                    <td className="tabular px-4 py-2.5 text-muted">{formatHeading(a.true_track)}</td>
                    <td className="px-4 py-2.5 text-muted">{a.origin_country ?? "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
