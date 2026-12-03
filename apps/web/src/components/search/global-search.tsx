"use client";

import { clsx } from "clsx";
import { Building2, Loader2, Plane, PlaneLanding, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { apiGet } from "@/lib/api";
import type { SearchResults } from "@/lib/types";

type Item = {
  key: string;
  href: string;
  icon: "aircraft" | "airport" | "airline";
  title: string;
  detail: string;
};

const ICONS = { aircraft: Plane, airport: PlaneLanding, airline: Building2 };

/** Search across live flights, airports and airlines; results link to detail pages. */
export function GlobalSearch({
  size = "lg",
  autoFocus = false,
}: {
  size?: "md" | "lg";
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loadingFor, setLoadingFor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const trimmed = query.trim();

  useEffect(() => {
    if (trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingFor(trimmed);
      apiGet<SearchResults>("/api/v1/search", { q: trimmed, limit: 6 }, { signal: controller.signal })
        .then((data) => {
          setResults(data);
          setError(false);
          setActive(0);
        })
        .catch((e: unknown) => !(e instanceof DOMException) && setError(true))
        .finally(() => !controller.signal.aborted && setLoadingFor(null));
    }, 200);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [trimmed]);

  const items: Item[] = useMemo(() => {
    if (!results || trimmed.length < 2) return [];
    return [
      ...results.aircraft.map((a) => ({
        key: `ac-${a.icao24}`,
        href: `/map?ac=${a.icao24}`,
        icon: "aircraft" as const,
        title: a.callsign ?? a.icao24.toUpperCase(),
        detail: `Live flight · ${a.icao24.toUpperCase()} · ${a.origin_country ?? "Unknown"}`,
      })),
      ...results.airports.map((a) => ({
        key: `ap-${a.ident}`,
        href: `/airports/${a.code}`,
        icon: "airport" as const,
        title: `${a.code} · ${a.name}`,
        detail: [a.municipality, a.country].filter(Boolean).join(", "),
      })),
      ...results.airlines.slice(0, 4).map((a) => ({
        key: `al-${a.icao}`,
        href: `/airlines/${a.icao}`,
        icon: "airline" as const,
        title: `${a.name}`,
        detail: `${a.icao}${a.iata ? ` / ${a.iata}` : ""} · ${a.live_count ?? 0} aircraft live`,
      })),
    ];
  }, [results, trimmed]);

  const show = open && trimmed.length >= 2;

  return (
    <div className="relative w-full">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (items[active]) router.push(items[active].href);
        }}
        className={clsx(
          "flex items-center gap-3 rounded-lg border border-border-strong bg-surface px-4 shadow-panel focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20",
          size === "lg" ? "h-14" : "h-11",
        )}
      >
        {loadingFor ? (
          <Loader2 className="size-5 animate-spin text-subtle" aria-hidden />
        ) : (
          <Search className="size-5 text-subtle" aria-hidden />
        )}
        <input
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Search a flight (BAW117), aircraft address, airport or airline"
          className="h-full w-full bg-transparent text-[15px] text-fg placeholder:text-subtle focus:outline-none"
          role="combobox"
          aria-label="Search flights, airports and airlines"
          aria-expanded={show}
          aria-controls={listId}
          aria-activedescendant={show && items[active] ? `${listId}-${items[active].key}` : undefined}
        />
      </form>
      {show && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-2 max-h-96 w-full animate-fade-in overflow-auto rounded-lg border border-border bg-surface p-1 shadow-panel"
        >
          {error && <li className="px-3 py-3 text-[13px] text-danger">Search is temporarily unavailable.</li>}
          {!error && items.length === 0 && !loadingFor && results && (
            <li className="px-3 py-3 text-[13px] text-muted">No live flights, airports or airlines match.</li>
          )}
          {items.map((item, index) => {
            const Icon = ICONS[item.icon];
            return (
              <li
                key={item.key}
                id={`${listId}-${item.key}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  router.push(item.href);
                }}
                onMouseEnter={() => setActive(index)}
                className={clsx(
                  "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5",
                  index === active && "bg-surface-hover",
                )}
              >
                <Icon className="size-4 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-fg">{item.title}</span>
                  <span className="block truncate text-xs text-subtle">{item.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
