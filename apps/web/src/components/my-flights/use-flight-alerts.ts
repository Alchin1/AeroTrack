"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Aircraft } from "@/lib/types";
import type { SavedAircraft } from "@/lib/user-data";

const STORAGE_KEY = "aerotrack:alerts";

export type AlertEvent = "appeared" | "took_off" | "landed";

/** Compare two observations of the same aircraft and describe what changed. */
export function detectAlertEvent(
  previous: Aircraft | undefined,
  current: Aircraft | undefined,
): AlertEvent | null {
  if (!previous && current) return "appeared";
  if (previous && current) {
    if (previous.on_ground && !current.on_ground) return "took_off";
    if (!previous.on_ground && current.on_ground) return "landed";
  }
  return null;
}

const MESSAGES: Record<AlertEvent, string> = {
  appeared: "is now being tracked",
  took_off: "has taken off",
  landed: "has landed",
};

function readEnabled(): Set<string> {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Browser notifications for saved aircraft. Alerts are evaluated against the live
 * feed while the page is open; nothing runs in the background after the tab closes.
 */
export function useFlightAlerts(live: Map<string, Aircraft>, saved: SavedAircraft[]) {
  const supported = typeof window !== "undefined" && "Notification" in window;
  const [enabled, setEnabled] = useState<Set<string>>(() =>
    typeof window === "undefined" ? new Set() : readEnabled(),
  );
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    supported ? Notification.permission : "unsupported",
  );
  const previous = useRef<Map<string, Aircraft> | null>(null);

  const toggle = useCallback(
    async (icao24: string) => {
      if (!supported) return;
      let current = Notification.permission;
      if (current === "default") current = await Notification.requestPermission();
      setPermission(current);
      if (current !== "granted") return;
      setEnabled((existing) => {
        const next = new Set(existing);
        if (next.has(icao24)) next.delete(icao24);
        else next.add(icao24);
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
        } catch {
          // ignore storage failures
        }
        return next;
      });
    },
    [supported],
  );

  useEffect(() => {
    if (live.size === 0) return;
    const before = previous.current;
    previous.current = live;
    if (!before || permission !== "granted") return;
    for (const item of saved) {
      if (!enabled.has(item.icao24)) continue;
      const event = detectAlertEvent(before.get(item.icao24), live.get(item.icao24));
      if (!event) continue;
      const name = live.get(item.icao24)?.callsign ?? item.callsign ?? item.icao24.toUpperCase();
      new Notification(`${name} ${MESSAGES[event]}`, {
        body: "Open AeroTrack to follow it on the live map.",
        tag: `${item.icao24}-${event}`,
        icon: "/icon.svg",
      });
    }
  }, [live, saved, enabled, permission]);

  return { supported, enabled, permission, toggle };
}
