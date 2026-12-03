import { useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY } from "./theme-script";
import { AVIATION_UNITS, type UnitPreferences } from "./units";

export type ThemePreference = "dark" | "light" | "system";
export type MapStyleId = "dark" | "light" | "streets" | "satellite";
export type ProjectionId = "mercator" | "globe";

export interface Preferences {
  theme: ThemePreference;
  units: UnitPreferences;
  mapStyle: MapStyleId;
  projection: ProjectionId;
  showAirports: boolean;
  showTrails: boolean;
  showLabels: boolean;
  clusterAircraft: boolean;
  showHeatmap: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "dark",
  units: AVIATION_UNITS,
  mapStyle: "dark",
  projection: "mercator",
  showAirports: true,
  showTrails: true,
  showLabels: false,
  clusterAircraft: true,
  showHeatmap: false,
};

const STORAGE_KEY = "aerotrack:preferences";

type Listener = () => void;
const listeners = new Set<Listener>();
let current: Preferences | null = null;

function read(): Preferences {
  if (current) return current;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Preferences>) : {};
    current = mergePreferences(parsed);
  } catch {
    current = DEFAULT_PREFERENCES;
  }
  return current;
}

export function mergePreferences(partial: Partial<Preferences> | null | undefined): Preferences {
  return {
    ...DEFAULT_PREFERENCES,
    ...(partial ?? {}),
    units: { ...DEFAULT_PREFERENCES.units, ...(partial?.units ?? {}) },
  };
}

export function resolveTheme(theme: ThemePreference): "dark" | "light" {
  if (theme !== "system") return theme;
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(theme: ThemePreference) {
  document.documentElement.setAttribute("data-theme", resolveTheme(theme));
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be unavailable (private mode); the theme still applies for this visit.
  }
}

export function setPreferences(update: Partial<Preferences>): Preferences {
  const next = mergePreferences({ ...read(), ...update, units: { ...read().units, ...update.units } });
  current = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures; preferences remain in memory.
  }
  if (update.theme) applyTheme(next.theme);
  listeners.forEach((listener) => listener());
  return next;
}

/** Replace preferences wholesale (e.g. after loading them from the user's account). */
export function hydratePreferences(prefs: Partial<Preferences>) {
  setPreferences(mergePreferences(prefs));
  applyTheme(read().theme);
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_PREFERENCES);
}

export function getPreferences(): Preferences {
  return typeof window === "undefined" ? DEFAULT_PREFERENCES : read();
}
