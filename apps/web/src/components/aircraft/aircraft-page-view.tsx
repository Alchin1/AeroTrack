"use client";

import { Map as MapIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo } from "react";
import { FeedStatusBadge } from "@/components/map/feed-status";
import { buttonClasses, Panel, Skeleton } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { CollectionPicker, SaveButton, ShareButton } from "@/components/user/save-actions";
import { RecordView } from "@/components/user/record-view";
import { useAircraftDetails } from "@/hooks/use-aircraft-details";
import { altitudeOf } from "@/lib/aircraft";
import { usePreferences } from "@/lib/preferences";
import { formatAltitude, formatUtcTime } from "@/lib/units";
import { AircraftDataSections, AircraftPhoto, PhaseBadge, RouteSummary } from "./aircraft-info";

const TrafficMap = dynamic(() => import("@/components/map/traffic-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-2" aria-hidden />,
});

export function AircraftPageView({ icao24 }: { icao24: string }) {
  const { details, track, loading, error, notFound } = useAircraftDetails(icao24, null);
  const { units } = usePreferences();
  const state = details?.state;
  const title = state?.callsign ?? details?.registry?.registration ?? icao24.toUpperCase();
  const aircraft = useMemo(() => (state ? [state] : []), [state]);
  const trail = useMemo<[number, number][]>(() => {
    const points: [number, number][] = track.map((p) => [p.longitude, p.latitude]);
    if (state) points.push([state.longitude, state.latitude]);
    return points;
  }, [track, state]);

  if (loading && !details) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-10 sm:px-6 lg:px-8" aria-busy="true">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (!details) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorState
          title={notFound ? "Aircraft not found" : "Aircraft details unavailable"}
          message={
            notFound
              ? `No aircraft with address ${icao24.toUpperCase()} is currently tracked or known to the registry.`
              : error
          }
          action={
            <Link href="/map" className={buttonClasses("secondary", "sm")}>
              Open live map
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <>
      <RecordView type="aircraft" itemRef={icao24} label={title} />
      <header className="border-b border-border bg-bg-elevated/40">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-4 py-8 sm:px-6 lg:px-8">
          <div>
            <p className="font-mono text-xs text-subtle">ICAO {icao24.toUpperCase()}</p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold tracking-tight text-fg">{title}</h1>
              {state && <PhaseBadge phase={state.phase} />}
            </div>
            <p className="mt-1 text-sm text-muted">
              {[
                details.airline?.name ?? details.route?.airline?.name,
                details.registry?.type &&
                  `${details.registry.manufacturer ?? ""} ${details.registry.type}`.trim(),
                details.registry?.registration,
              ]
                .filter(Boolean)
                .join(" · ") || "Operator and type unavailable"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SaveButton
              target={{
                type: "aircraft",
                icao24,
                callsign: state?.callsign,
                registration: details.registry?.registration,
                aircraftType: details.registry?.type,
              }}
            />
            <CollectionPicker type="aircraft" itemRef={icao24} label={title} />
            <ShareButton path={`/aircraft/${icao24}`} title={`${title} on AeroTrack`} />
            {state && (
              <Link
                href={`/map?ac=${icao24}&lat=${state.latitude}&lon=${state.longitude}&z=7`}
                className={buttonClasses("primary", "sm")}
              >
                <MapIcon className="size-3.5" aria-hidden /> Live map
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_380px] lg:px-8">
        <div className="min-w-0 space-y-6">
          <FeedStatusBadge status={details.status} error={null} className="w-fit" />
          {state ? (
            <div className="h-[360px] overflow-hidden rounded-lg border border-border">
              <TrafficMap
                center={[state.longitude, state.latitude]}
                zoom={6}
                aircraft={aircraft}
                trail={trail}
                label={`Position of ${title}`}
              />
            </div>
          ) : (
            <Panel className="p-6 text-[13px] text-muted">
              This aircraft is not in the current snapshot. Registry information is shown where available.
            </Panel>
          )}
          <Panel className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-fg">Route</h2>
            <RouteSummary details={details} />
          </Panel>
          <Panel>
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">
              Recorded positions ({track.length})
            </h2>
            {track.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-muted">
                No positions have been recorded for this aircraft in the retention window yet.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 bg-surface-2 text-xs text-subtle">
                    <tr>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Time
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Position
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Altitude
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...track].reverse().map((p) => (
                      <tr key={p.time} className="border-t border-border">
                        <td className="tabular px-4 py-2 text-muted">{formatUtcTime(p.time)}</td>
                        <td className="tabular px-4 py-2 font-mono text-xs text-muted">
                          {p.latitude.toFixed(3)}, {p.longitude.toFixed(3)}
                        </td>
                        <td className="tabular px-4 py-2 text-muted">
                          {formatAltitude(p.altitude, units.altitude)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <aside className="space-y-6">
          <AircraftPhoto details={details} />
          <Panel className="p-4">
            <AircraftDataSections details={details} />
          </Panel>
          {state && (
            <p className="text-[11px] text-subtle">
              Current altitude {formatAltitude(altitudeOf(state), units.altitude)}. Positions from the OpenSky
              Network; registry and route data from adsbdb.
            </p>
          )}
        </aside>
      </div>
    </>
  );
}
