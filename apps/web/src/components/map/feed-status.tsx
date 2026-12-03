"use client";

import { clsx } from "clsx";
import { useNow } from "@/hooks/use-now";
import type { RegionalStatus } from "@/hooks/use-regional-traffic";
import type { FeedStatus } from "@/lib/types";
import { formatAge, formatNumber } from "@/lib/units";

const LABELS = {
  live: "Live",
  stale: "Delayed",
  unavailable: "Unavailable",
  demo: "Demo data",
} as const;

const DOT = {
  live: "bg-success",
  stale: "bg-warning",
  unavailable: "bg-danger",
  demo: "bg-warning",
} as const;

export function describeFeed(status: FeedStatus | null, clientError: string | null, now: number) {
  if (!status) {
    return clientError
      ? { state: "unavailable" as const, detail: clientError }
      : { state: null, detail: "Connecting to the data feed…" };
  }
  const age = status.data_time && now ? formatAge(status.data_time, now) : "recently";
  if (clientError) {
    return {
      state: "stale" as const,
      detail: `Connection lost — showing data from ${age ?? "earlier"}. Retrying…`,
    };
  }
  switch (status.state) {
    case "live":
      return { state: "live" as const, detail: `Updated ${age}` };
    case "stale":
      return {
        state: "stale" as const,
        detail: `Last successful update ${age}${status.last_error ? ` · ${status.last_error}` : ""}`,
      };
    case "demo":
      return { state: "demo" as const, detail: "Simulated aircraft — not real traffic" };
    default:
      return {
        state: "unavailable" as const,
        detail: status.last_error ? `Provider error: ${status.last_error}` : "No data received yet",
      };
  }
}

/** Status for regional (viewport) live traffic, with the required ODbL attribution. */
export function RegionalStatusBadge({
  active,
  status,
  error,
  count,
}: {
  active: boolean;
  status: RegionalStatus | null;
  error: string | null;
  count: number;
}) {
  const now = useNow(5000);
  const state = !active ? null : error && !status ? "unavailable" : (status?.state ?? null);
  const detail = !active
    ? "Zoom in to load live aircraft"
    : state === "live"
      ? `Regional · updated ${status?.data_time && now ? formatAge(status.data_time, now) : "recently"}${count < 15 ? " · limited receiver coverage here" : ""}`
      : state === "stale"
        ? `Showing cached data · ${status?.last_error ?? "provider limit"}`
        : state === "unavailable"
          ? (status?.last_error ?? error ?? "Regional data unavailable")
          : "Loading regional traffic…";
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 rounded-md border border-border bg-surface/95 px-3 py-1.5 text-[12px] shadow-panel backdrop-blur"
    >
      <span
        className={clsx(
          "size-2 rounded-full",
          state ? DOT[state] : "bg-subtle",
          state === "live" && "animate-pulse-dot",
        )}
      />
      <span className="font-medium text-fg">
        {state === "live" ? "Live" : state ? LABELS[state] : "Regional"}
      </span>
      {active && state !== "unavailable" && (
        <span className="tabular text-muted">{formatNumber(count)} aircraft</span>
      )}
      <span className="hidden truncate text-subtle sm:inline" suppressHydrationWarning>
        {detail}
      </span>
      <a
        href="https://adsb.lol"
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 text-subtle underline hover:text-muted"
      >
        adsb.lol
      </a>
    </div>
  );
}

export function FeedStatusBadge({
  status,
  error,
  count,
  className,
}: {
  status: FeedStatus | null;
  error: string | null;
  count?: number;
  className?: string;
}) {
  const now = useNow(5000);
  const { state, detail } = describeFeed(status, error, now);
  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        "flex items-center gap-2.5 rounded-md border border-border bg-surface/95 px-3 py-1.5 text-[12px] shadow-panel backdrop-blur",
        className,
      )}
    >
      <span className="relative flex size-2">
        <span
          className={clsx(
            "size-2 rounded-full",
            state ? DOT[state] : "bg-subtle",
            state === "live" && "animate-pulse-dot",
          )}
        />
      </span>
      <span className="font-medium text-fg">{state ? LABELS[state] : "Connecting"}</span>
      {typeof count === "number" && state && state !== "unavailable" && (
        <span className="tabular text-muted">{formatNumber(count)} aircraft</span>
      )}
      <span className="hidden truncate text-subtle sm:inline" suppressHydrationWarning>
        {detail}
      </span>
    </div>
  );
}
