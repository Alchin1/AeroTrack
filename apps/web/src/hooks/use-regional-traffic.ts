"use client";

import { useEffect, useMemo, useState } from "react";
import { decodeFeed } from "@/lib/aircraft";
import { apiGet } from "@/lib/api";
import type { Aircraft, AircraftFeed } from "@/lib/types";

/** Regional data is requested from this zoom level (a 250 NM query fills the view). */
export const REGIONAL_MIN_ZOOM = 4.5;
const CELL_DEGREES = 2;
const POLL_MS = 60_000;
const KEEP_CELLS_MS = 5 * 60_000;

export interface RegionalStatus {
  state: "live" | "stale" | "unavailable";
  source: string;
  attribution: string;
  data_time: number | null;
  age_seconds: number | null;
  last_error: string | null;
}

interface RegionalResponse extends Omit<AircraftFeed, "status"> {
  status: RegionalStatus;
  hints: Record<string, { registration: string | null; type: string | null }>;
}

interface Cell {
  aircraft: Aircraft[];
  hints: RegionalResponse["hints"];
  status: RegionalStatus;
  receivedAt: number;
}

/** Grid cell for a position; matches the server's snapping so requests share its cache. */
export function regionalCell(latitude: number, longitude: number): string {
  const lat = (Math.floor((latitude + 90) / CELL_DEGREES) + 0.5) * CELL_DEGREES - 90;
  const lon = (Math.floor((longitude + 180) / CELL_DEGREES) + 0.5) * CELL_DEGREES - 180;
  return `${lat.toFixed(1)},${lon.toFixed(1)}`;
}

/**
 * Live traffic around the map centre from the API's regional provider. Recently
 * loaded cells are kept for a few minutes so panning doesn't empty the map; data
 * older than that is dropped rather than shown as current.
 */
export function useRegionalTraffic(
  enabled: boolean,
  view: { latitude: number; longitude: number; zoom: number },
) {
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [error, setError] = useState<string | null>(null);
  const active = enabled && view.zoom >= REGIONAL_MIN_ZOOM;
  const cell = regionalCell(view.latitude, view.longitude);

  useEffect(() => {
    if (!active) return;
    const [lat, lon] = cell.split(",").map(Number);
    const controller = new AbortController();
    const load = () =>
      apiGet<RegionalResponse>(
        "/api/v1/aircraft/area",
        { lat, lon, radius_nm: 250 },
        { signal: controller.signal },
      )
        .then((data) => {
          const now = Date.now();
          setError(null);
          setCells((previous) => {
            const next: Record<string, Cell> = {};
            for (const [key, value] of Object.entries(previous)) {
              if (now - value.receivedAt < KEEP_CELLS_MS) next[key] = value;
            }
            next[cell] = {
              aircraft: decodeFeed({ ...data, status: {} as AircraftFeed["status"] }),
              hints: data.hints,
              status: data.status,
              receivedAt: now,
            };
            return next;
          });
        })
        .catch((cause: unknown) => {
          if (cause instanceof DOMException && cause.name === "AbortError") return;
          setError(cause instanceof Error ? cause.message : "Regional traffic is unavailable.");
        });
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [active, cell]);

  const merged = useMemo(() => {
    const byIcao = new Map<string, Aircraft>();
    const hints: RegionalResponse["hints"] = {};
    for (const value of Object.values(cells)) {
      Object.assign(hints, value.hints);
      for (const a of value.aircraft) {
        const existing = byIcao.get(a.icao24);
        if (!existing || (a.last_contact ?? 0) > (existing.last_contact ?? 0)) byIcao.set(a.icao24, a);
      }
    }
    return { aircraft: [...byIcao.values()], hints };
  }, [cells]);

  return {
    active,
    aircraft: merged.aircraft,
    hints: merged.hints,
    status: cells[cell]?.status ?? null,
    error,
  };
}
