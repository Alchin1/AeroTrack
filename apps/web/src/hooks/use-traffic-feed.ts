"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { decodeFeed } from "@/lib/aircraft";
import { ApiError } from "@/lib/api";
import type { Aircraft, AircraftFeed, FeedStatus } from "@/lib/types";

export interface TrafficFeedState {
  aircraft: Aircraft[];
  status: FeedStatus | null;
  /** Error from the most recent poll, if it failed. Earlier data is kept. */
  error: string | null;
  /** Unix ms of the last successful response from the AeroTrack API. */
  lastSuccessAt: number | null;
  loading: boolean;
  refresh: () => void;
}

const MIN_POLL_MS = 10_000;
const MAX_POLL_MS = 60_000;
const MAX_BACKOFF_MS = 120_000;

/** Poll interval derived from how often the server refreshes its snapshot. */
export function pollIntervalFor(status: FeedStatus | null): number {
  if (!status) return MIN_POLL_MS;
  const third = (status.refresh_interval_seconds * 1000) / 3;
  return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, third));
}

/**
 * Polls `/api/v1/aircraft`, skipping decoding when the snapshot has not changed,
 * pausing while the tab is hidden and backing off exponentially on errors.
 */
export function useTrafficFeed(enabled = true): TrafficFeedState {
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSuccessAt, setLastSuccessAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const versionRef = useRef<string | null>(null);
  const failuresRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let cancelled = false;

    const schedule = (ms: number) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setTick((t) => t + 1), ms);
    };

    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      const onVisible = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVisible);
          setTick((t) => t + 1);
        }
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => document.removeEventListener("visibilitychange", onVisible);
    }

    (async () => {
      try {
        const response = await fetch("/api/v1/aircraft", {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          let message = `The AeroTrack API responded with status ${response.status}.`;
          try {
            const body = await response.json();
            message = body?.error?.message ?? message;
          } catch {
            // keep default message
          }
          throw new ApiError(message, response.status, "http_error");
        }
        const feed = (await response.json()) as AircraftFeed;
        if (cancelled) return;
        const version = `${feed.status.source}-${feed.status.data_time}-${feed.aircraft.length}`;
        if (version !== versionRef.current) {
          versionRef.current = version;
          setAircraft(decodeFeed(feed));
        }
        setStatus(feed.status);
        setError(null);
        setLastSuccessAt(Date.now());
        failuresRef.current = 0;
        schedule(pollIntervalFor(feed.status));
      } catch (cause) {
        if (cancelled || (cause instanceof DOMException && cause.name === "AbortError")) return;
        failuresRef.current += 1;
        setError(cause instanceof Error ? cause.message : "Unable to reach the AeroTrack API.");
        schedule(Math.min(MAX_BACKOFF_MS, MIN_POLL_MS * 2 ** (failuresRef.current - 1)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [enabled, tick]);

  return { aircraft, status, error, lastSuccessAt, loading, refresh };
}
