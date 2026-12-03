"use client";

import { clsx } from "clsx";
import { Building2, Loader2, Plane, PlaneLanding, Search, X } from "lucide-react";
import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { apiGet } from "@/lib/api";
import type { Aircraft, Airline, AirportSummary, SearchResults } from "@/lib/types";

type Result =
  | { kind: "aircraft"; key: string; aircraft: Aircraft }
  | { kind: "airport"; key: string; airport: AirportSummary }
  | { kind: "airline"; key: string; airline: Airline };

export interface MapSearchHandle {
  focus: () => void;
}

interface MapSearchProps {
  aircraft: Aircraft[];
  onSelectAircraft: (aircraft: Aircraft) => void;
  onSelectAirport: (airport: AirportSummary) => void;
  onSelectAirline: (airline: Airline) => void;
}

export const MapSearch = forwardRef<MapSearchHandle, MapSearchProps>(function MapSearch(
  { aircraft, onSelectAircraft, onSelectAirport, onSelectAirline },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<{ airports: AirportSummary[]; airlines: Airline[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const listId = useId();

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));

  const needle = query.trim().toUpperCase();

  // Aircraft are matched locally against the live feed for instant results.
  const localAircraft = useMemo(() => {
    if (needle.length < 2) return [];
    const exact: Aircraft[] = [];
    const prefix: Aircraft[] = [];
    for (const a of aircraft) {
      const cs = a.callsign?.toUpperCase() ?? "";
      if (cs === needle || a.icao24 === needle.toLowerCase()) exact.push(a);
      else if (cs.startsWith(needle) || (needle.length >= 3 && a.icao24.startsWith(needle.toLowerCase())))
        prefix.push(a);
      if (exact.length + prefix.length > 40) break;
    }
    return [...exact, ...prefix].slice(0, 6);
  }, [aircraft, needle]);

  useEffect(() => {
    if (needle.length < 2) {
      setRemote(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await apiGet<SearchResults>(
          "/api/v1/search",
          { q: query.trim(), limit: 5 },
          { signal: controller.signal },
        );
        setRemote({ airports: data.airports, airlines: data.airlines });
      } catch {
        // Search remains usable with local aircraft results.
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [needle, query]);

  const results: Result[] = useMemo(
    () => [
      ...localAircraft.map((a) => ({ kind: "aircraft" as const, key: `ac-${a.icao24}`, aircraft: a })),
      ...(remote?.airports ?? []).map((a) => ({
        kind: "airport" as const,
        key: `ap-${a.ident}`,
        airport: a,
      })),
      ...(remote?.airlines ?? [])
        .slice(0, 3)
        .map((a) => ({ kind: "airline" as const, key: `al-${a.icao}`, airline: a })),
    ],
    [localAircraft, remote],
  );

  useEffect(() => setActive(0), [needle]);

  function choose(result: Result) {
    if (result.kind === "aircraft") onSelectAircraft(result.aircraft);
    else if (result.kind === "airport") onSelectAirport(result.airport);
    else onSelectAirline(result.airline);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  const showList = open && needle.length >= 2;

  return (
    <div className="relative w-full">
      <div className="flex h-10 items-center gap-2 rounded-md border border-border bg-surface/95 px-3 shadow-panel backdrop-blur focus-within:border-accent">
        {loading ? (
          <Loader2 className="size-4 animate-spin text-subtle" aria-hidden />
        ) : (
          <Search className="size-4 text-subtle" aria-hidden />
        )}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              choose(results[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder="Search flight, ICAO24, airport, airline"
          className="h-full w-full bg-transparent text-sm text-fg placeholder:text-subtle focus:outline-none"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${listId}-${results[active].key}` : undefined}
          aria-label="Search aircraft, airports and airlines"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="text-subtle hover:text-fg"
            aria-label="Clear search"
          >
            <X className="size-4" aria-hidden />
          </button>
        ) : (
          <kbd className="hidden rounded border border-border px-1.5 text-[10px] text-subtle sm:inline">
            /
          </kbd>
        )}
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1.5 max-h-[60vh] w-full animate-fade-in overflow-auto rounded-md border border-border bg-surface p-1 shadow-panel"
        >
          {results.length === 0 && !loading && (
            <li className="px-3 py-3 text-[13px] text-muted">No matching aircraft, airports or airlines.</li>
          )}
          {results.map((result, index) => (
            <li
              key={result.key}
              id={`${listId}-${result.key}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(result);
              }}
              onMouseEnter={() => setActive(index)}
              className={clsx(
                "flex cursor-pointer items-center gap-3 rounded px-2.5 py-2 text-[13px]",
                index === active ? "bg-surface-hover" : "",
              )}
            >
              {result.kind === "aircraft" && (
                <>
                  <Plane className="size-4 shrink-0 text-accent" aria-hidden />
                  <span className="font-medium text-fg">
                    {result.aircraft.callsign ?? result.aircraft.icao24.toUpperCase()}
                  </span>
                  <span className="truncate text-muted">
                    {result.aircraft.icao24.toUpperCase()} · {result.aircraft.origin_country ?? "Unknown"}
                  </span>
                </>
              )}
              {result.kind === "airport" && (
                <>
                  <PlaneLanding className="size-4 shrink-0 text-cyan" aria-hidden />
                  <span className="font-medium text-fg">{result.airport.code}</span>
                  <span className="truncate text-muted">
                    {result.airport.name}
                    {result.airport.municipality ? ` · ${result.airport.municipality}` : ""}
                  </span>
                </>
              )}
              {result.kind === "airline" && (
                <>
                  <Building2 className="size-4 shrink-0 text-warning" aria-hidden />
                  <span className="font-medium text-fg">{result.airline.icao}</span>
                  <span className="truncate text-muted">{result.airline.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-subtle">
                    {result.airline.live_count ?? 0} live
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
