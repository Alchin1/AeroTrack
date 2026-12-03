"use client";

import { clsx } from "clsx";
import { ArrowDownRight, ArrowRight, ArrowUpRight, MoveRight } from "lucide-react";
import Link from "next/link";
import { Badge, DataRow } from "@/components/ui/primitives";
import { useNow } from "@/hooks/use-now";
import { altitudeOf, CATEGORY_LABELS, EMERGENCY_SQUAWKS, POSITION_SOURCES } from "@/lib/aircraft";
import { usePreferences } from "@/lib/preferences";
import type { AircraftDetails, FlightPhase, RouteAirport } from "@/lib/types";
import {
  compassPoint,
  formatAge,
  formatAltitude,
  formatCoordinate,
  formatDistance,
  formatHeading,
  formatSpeed,
  formatUtcTime,
  formatVerticalRate,
} from "@/lib/units";

const PHASE_LABEL: Record<FlightPhase, string> = {
  ground: "On ground",
  climbing: "Climbing",
  descending: "Descending",
  level: "Level flight",
  unknown: "Phase unknown",
};

export function PhaseBadge({ phase }: { phase: FlightPhase }) {
  const Icon = phase === "climbing" ? ArrowUpRight : phase === "descending" ? ArrowDownRight : ArrowRight;
  return (
    <Badge tone={phase === "ground" ? "neutral" : "accent"}>
      {phase !== "ground" && phase !== "unknown" && <Icon className="size-3" aria-hidden />}
      {PHASE_LABEL[phase]}
    </Badge>
  );
}

function RouteEnd({ airport, align }: { airport: RouteAirport | null; align: "left" | "right" }) {
  const code = airport?.iata ?? airport?.icao;
  return (
    <div className={clsx("min-w-0", align === "right" && "text-right")}>
      {code ? (
        <Link
          href={`/airports/${code}`}
          className="text-2xl font-semibold tracking-tight text-fg hover:text-accent"
        >
          {code}
        </Link>
      ) : (
        <span className="text-2xl font-semibold text-subtle">—</span>
      )}
      <p className="truncate text-xs text-muted">{airport?.municipality ?? airport?.name ?? "Unknown"}</p>
    </div>
  );
}

export function RouteSummary({ details }: { details: AircraftDetails }) {
  const route = details.route;
  if (!route || (!route.origin && !route.destination)) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-3 text-[13px] text-muted">
        Departure and arrival airports are unavailable for this flight.
      </p>
    );
  }
  return (
    <div>
      <div className="flex items-center gap-3">
        <RouteEnd airport={route.origin} align="left" />
        <div className="flex flex-1 items-center gap-1 text-subtle" aria-hidden>
          <span className="h-px flex-1 bg-border-strong" />
          <MoveRight className="size-4" />
          <span className="h-px flex-1 bg-border-strong" />
        </div>
        <RouteEnd airport={route.destination} align="right" />
      </div>
      <p className="mt-2 text-[11px] leading-snug text-subtle">
        Scheduled route for callsign {route.callsign ?? details.state?.callsign} from the Virtual Radar Server
        standing-data (CC0) route database. It may differ from the flight actually being operated.
      </p>
    </div>
  );
}

export function AircraftPhoto({ details }: { details: AircraftDetails }) {
  const photo = details.photo;
  if (!photo) return null;
  return (
    <figure className="overflow-hidden rounded-md border border-border bg-surface-2">
      {/* Third-party photo shown as provided; credit and link are required by Planespotters.net. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.src}
        alt={`Aircraft ${details.registry?.registration ?? details.icao24.toUpperCase()}`}
        width={photo.width ?? 420}
        height={photo.height ?? 280}
        loading="lazy"
        className="aspect-[3/2] w-full object-cover"
      />
      <figcaption className="flex justify-between gap-2 px-2.5 py-1.5 text-[11px] text-subtle">
        <span className="truncate">© {photo.photographer ?? "Unknown photographer"}</span>
        {photo.link && (
          <a
            href={photo.link}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 underline hover:text-muted"
          >
            {photo.source}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

export function AircraftDataSections({ details }: { details: AircraftDetails }) {
  const { units } = usePreferences();
  const now = useNow(5000);
  const state = details.state;
  const registry = details.registry;
  const emergency = state?.squawk ? EMERGENCY_SQUAWKS[state.squawk] : undefined;
  const nearest = details.nearest_airport;

  return (
    <div className="space-y-5">
      {emergency && (
        <div
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger"
        >
          Squawk {state?.squawk}: {emergency}
        </div>
      )}

      {state ? (
        <section aria-labelledby="flight-data-heading">
          <h3
            id="flight-data-heading"
            className="mb-1 text-xs font-semibold tracking-wider text-subtle uppercase"
          >
            Flight data
          </h3>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border">
            {[
              ["Altitude", formatAltitude(altitudeOf(state), units.altitude)],
              ["Ground speed", formatSpeed(state.velocity, units.speed)],
              [
                "Track",
                state.true_track === null
                  ? "—"
                  : `${formatHeading(state.true_track)} ${compassPoint(state.true_track)}`,
              ],
              ["Vertical rate", formatVerticalRate(state.vertical_rate, units.vertical)],
            ].map(([label, value]) => (
              <div key={label} className="bg-surface px-3 py-2.5">
                <p className="text-[11px] text-subtle">{label}</p>
                <p
                  className={clsx(
                    "tabular mt-0.5 text-[15px] font-medium",
                    value === "—" ? "text-subtle" : "text-fg",
                  )}
                >
                  {value === "—" ? "Unavailable" : value}
                </p>
              </div>
            ))}
          </div>
          <dl className="mt-2 divide-y divide-border">
            <DataRow label="Status" value={PHASE_LABEL[state.phase]} />
            <DataRow
              label="Barometric altitude"
              value={formatAltitude(state.baro_altitude, units.altitude)}
              mono
            />
            <DataRow
              label="Geometric altitude"
              value={formatAltitude(state.geo_altitude, units.altitude)}
              mono
            />
            <DataRow label="Squawk" value={state.squawk} mono />
            <DataRow
              label="Position"
              value={`${formatCoordinate(state.latitude, "lat")}, ${formatCoordinate(state.longitude, "lon")}`}
              mono
            />
            <DataRow
              label="Last position update"
              value={
                state.time_position
                  ? `${formatUtcTime(state.time_position)} (${formatAge(state.time_position, now || state.time_position)})`
                  : null
              }
            />
            <DataRow
              label="Position source"
              value={state.position_source !== null ? POSITION_SOURCES[state.position_source] : null}
            />
            {nearest && (
              <DataRow
                label="Nearest airport"
                value={
                  <Link href={`/airports/${nearest.code}`} className="hover:text-accent">
                    {nearest.code} · {formatDistance(nearest.distance_km, units.distance)}
                  </Link>
                }
              />
            )}
          </dl>
        </section>
      ) : (
        <p className="rounded-md border border-dashed border-border px-3 py-3 text-[13px] text-muted">
          This aircraft is not in the current snapshot, so live position data is unavailable.
        </p>
      )}

      <section aria-labelledby="aircraft-heading">
        <h3 id="aircraft-heading" className="mb-1 text-xs font-semibold tracking-wider text-subtle uppercase">
          Aircraft
        </h3>
        <dl className="divide-y divide-border">
          <DataRow label="ICAO 24-bit address" value={details.icao24.toUpperCase()} mono />
          <DataRow label="Registration" value={registry?.registration} mono />
          <DataRow
            label="Model"
            value={registry?.type ? `${registry.manufacturer ?? ""} ${registry.type}`.trim() : null}
          />
          <DataRow label="ICAO type code" value={registry?.icao_type} mono />
          <DataRow label="Registered owner" value={registry?.owner} />
          <DataRow label="Country of registration" value={state?.origin_country ?? registry?.owner_country} />
          <DataRow
            label="Emitter category"
            value={state?.category ? CATEGORY_LABELS[state.category] : null}
          />
        </dl>
        {details.sources.registry === false && (
          <p className="mt-1 text-[11px] text-warning">Registry lookup is temporarily unavailable.</p>
        )}
      </section>
    </div>
  );
}
