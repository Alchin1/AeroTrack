"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, buttonClasses, Skeleton } from "@/components/ui/primitives";
import { apiGet } from "@/lib/api";
import { usePreferences } from "@/lib/preferences";
import type { AirportDetails, AirportWeather } from "@/lib/types";
import { formatTemperature } from "@/lib/units";

export function AirportMiniPanel({ code, onClose }: { code: string; onClose: () => void }) {
  const [airport, setAirport] = useState<AirportDetails | null>(null);
  const [weather, setWeather] = useState<AirportWeather | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { units } = usePreferences();

  useEffect(() => {
    // The parent keys this component by airport code, so state starts fresh per airport.
    const controller = new AbortController();
    apiGet<AirportDetails>(`/api/v1/airports/${code}`, undefined, { signal: controller.signal })
      .then(setAirport)
      .catch((e: Error) => e.name !== "AbortError" && setError(e.message));
    apiGet<AirportWeather>(`/api/v1/airports/${code}/weather`, undefined, { signal: controller.signal })
      .then(setWeather)
      .catch(() => undefined);
    return () => controller.abort();
  }, [code]);

  const metar = weather?.metar;
  return (
    <aside
      aria-label={`Airport ${code}`}
      className="pointer-events-auto w-full animate-slide-in rounded-lg border border-border bg-surface/98 shadow-panel"
    >
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-fg">{code}</h2>
            {airport?.icao && airport.icao !== code && (
              <span className="font-mono text-xs text-muted">{airport.icao}</span>
            )}
          </div>
          {airport ? (
            <p className="truncate text-[13px] text-muted">{airport.name}</p>
          ) : (
            <Skeleton className="mt-1 h-4 w-48" />
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className={buttonClasses("ghost", "icon", "-mt-1 -mr-2")}
          aria-label="Close airport details"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>
      <div className="space-y-3 px-4 py-3 text-[13px]">
        {error && <p className="text-danger">{error}</p>}
        {airport && (
          <p className="text-muted">
            {[airport.municipality, airport.region, airport.country].filter(Boolean).join(", ")}
          </p>
        )}
        {metar ? (
          <div className="rounded-md border border-border bg-surface-2 px-3 py-2">
            <div className="mb-1 flex items-center gap-2">
              {metar.flight_category && (
                <Badge tone={metar.flight_category === "VFR" ? "success" : "warning"}>
                  {metar.flight_category}
                </Badge>
              )}
              <span className="text-muted">
                {formatTemperature(metar.temperature_c, units.temperature)} · Wind{" "}
                {metar.wind_direction_deg ?? "—"}° at {metar.wind_speed_kt ?? "—"} kt
              </span>
            </div>
            <p className="font-mono text-[11px] leading-relaxed break-words text-subtle">{metar.raw}</p>
          </div>
        ) : weather ? (
          <p className="text-subtle">No current METAR for this airport.</p>
        ) : null}
        <Link href={`/airports/${code}`} className={buttonClasses("secondary", "sm", "w-full")}>
          Airport details and traffic <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </aside>
  );
}
