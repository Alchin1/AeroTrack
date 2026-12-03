"use client";

import { clsx } from "clsx";
import { Crosshair, ExternalLink, X } from "lucide-react";
import Link from "next/link";
import {
  AircraftDataSections,
  AircraftPhoto,
  PhaseBadge,
  RouteSummary,
} from "@/components/aircraft/aircraft-info";
import { ErrorState } from "@/components/ui/states";
import { Badge, Button, buttonClasses, Skeleton } from "@/components/ui/primitives";
import { CollectionPicker, SaveButton, ShareButton } from "@/components/user/save-actions";
import type { AircraftDetailsState } from "@/hooks/use-aircraft-details";

export function AircraftPanel({
  icao24,
  state,
  following,
  onToggleFollow,
  onClose,
  playback,
}: {
  icao24: string;
  state: AircraftDetailsState;
  following: boolean;
  onToggleFollow: () => void;
  onClose: () => void;
  playback: boolean;
}) {
  const { details, loading, error, notFound } = state;
  const callsign = details?.state?.callsign;
  const title = callsign ?? details?.registry?.registration ?? icao24.toUpperCase();

  return (
    <aside
      aria-label={`Details for ${title}`}
      className="pointer-events-auto flex max-h-full w-full animate-slide-in flex-col overflow-hidden rounded-lg border border-border bg-surface/98 shadow-panel backdrop-blur"
    >
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-semibold tracking-tight text-fg">{title}</h2>
            {details?.state && <PhaseBadge phase={details.state.phase} />}
            {details?.status.state === "demo" && <Badge tone="warning">Demo</Badge>}
            {playback && <Badge tone="cyan">Playback</Badge>}
          </div>
          <p className="truncate text-[13px] text-muted">
            {details?.airline?.name ??
              details?.route?.airline?.name ??
              (details ? "Operator unavailable" : " ")}
            {details?.registry?.icao_type ? ` · ${details.registry.icao_type}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={buttonClasses("ghost", "icon", "-mt-1 -mr-2")}
          aria-label="Close aircraft details"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {loading && !details ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading aircraft details">
            <Skeleton className="aspect-[3/2] w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : error && !details ? (
          <ErrorState
            title={notFound ? "Aircraft no longer tracked" : "Details unavailable"}
            message={notFound ? "This aircraft is not in the current data snapshot." : error}
          />
        ) : details ? (
          <>
            <AircraftPhoto details={details} />
            <RouteSummary details={details} />
            <AircraftDataSections details={details} />
          </>
        ) : null}
      </div>

      {details && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
          {!playback && (
            <Button
              variant={following ? "primary" : "secondary"}
              size="sm"
              onClick={onToggleFollow}
              aria-pressed={following}
            >
              <Crosshair className="size-3.5" aria-hidden /> {following ? "Following" : "Follow"}
            </Button>
          )}
          <SaveButton
            compact
            target={{
              type: "aircraft",
              icao24: details.icao24,
              callsign: details.state?.callsign,
              registration: details.registry?.registration,
              aircraftType: details.registry?.type,
            }}
          />
          <CollectionPicker type="aircraft" itemRef={details.icao24} label={title} />
          <ShareButton compact path={`/aircraft/${details.icao24}`} title={`${title} on AeroTrack`} />
          <Link
            href={`/aircraft/${details.icao24}`}
            className={clsx(buttonClasses("ghost", "sm"), "ml-auto")}
          >
            Full details <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        </footer>
      )}
    </aside>
  );
}
