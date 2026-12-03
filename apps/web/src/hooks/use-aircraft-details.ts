"use client";

import { useEffect, useState } from "react";
import { ApiError, apiGet } from "@/lib/api";
import type { AircraftDetails, TrackPoint } from "@/lib/types";

export interface AircraftDetailsState {
  details: AircraftDetails | null;
  track: TrackPoint[];
  loading: boolean;
  error: string | null;
  notFound: boolean;
}

/**
 * Loads details and the recorded track for one aircraft. Re-fetches whenever the
 * underlying snapshot changes (`snapshotTime`) so values stay in sync with the map.
 */
export function useAircraftDetails(
  icao24: string | null,
  snapshotTime: number | null,
  callsign: string | null = null,
): AircraftDetailsState {
  const [state, setState] = useState<AircraftDetailsState & { icao24: string | null }>({
    icao24: null,
    details: null,
    track: [],
    loading: false,
    error: null,
    notFound: false,
  });

  useEffect(() => {
    if (!icao24) return;
    const controller = new AbortController();
    const { signal } = controller;
    Promise.allSettled([
      apiGet<AircraftDetails>(`/api/v1/aircraft/${icao24}`, { callsign: callsign ?? undefined }, { signal }),
      apiGet<{ points: TrackPoint[] }>(`/api/v1/aircraft/${icao24}/track`, undefined, { signal }),
    ]).then(([detailsResult, trackResult]) => {
      if (signal.aborted) return;
      setState((previous) => {
        const base = previous.icao24 === icao24 ? previous : { ...EMPTY, icao24 };
        const next = { ...base, loading: false };
        if (detailsResult.status === "fulfilled") {
          next.details = detailsResult.value;
          next.error = null;
          next.notFound = false;
        } else {
          const error = detailsResult.reason;
          next.notFound = error instanceof ApiError && error.status === 404;
          next.error = error instanceof Error ? error.message : "Unable to load aircraft details.";
        }
        if (trackResult.status === "fulfilled") next.track = trackResult.value.points;
        return next;
      });
    });
    return () => controller.abort();
  }, [icao24, snapshotTime, callsign]);

  // State left over from a previous selection is never shown for a new one.
  if (state.icao24 !== icao24) return { ...EMPTY, loading: Boolean(icao24) };
  return state;
}

const EMPTY: AircraftDetailsState = {
  details: null,
  track: [],
  loading: false,
  error: null,
  notFound: false,
};
