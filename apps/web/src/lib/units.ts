/** Unit conversion and formatting. The API always returns SI units. */

export type AltitudeUnit = "ft" | "m";
export type SpeedUnit = "kt" | "kmh" | "mph";
export type DistanceUnit = "km" | "nm" | "mi";
export type VerticalUnit = "fpm" | "ms";
export type TemperatureUnit = "c" | "f";

export interface UnitPreferences {
  altitude: AltitudeUnit;
  speed: SpeedUnit;
  distance: DistanceUnit;
  vertical: VerticalUnit;
  temperature: TemperatureUnit;
}

export const AVIATION_UNITS: UnitPreferences = {
  altitude: "ft",
  speed: "kt",
  distance: "nm",
  vertical: "fpm",
  temperature: "c",
};

export const METRIC_UNITS: UnitPreferences = {
  altitude: "m",
  speed: "kmh",
  distance: "km",
  vertical: "ms",
  temperature: "c",
};

export const M_TO_FT = 3.28084;
export const MS_TO_KT = 1.943844;
export const MS_TO_KMH = 3.6;
export const MS_TO_MPH = 2.236936;
export const KM_TO_NM = 0.539957;
export const KM_TO_MI = 0.621371;

export const UNAVAILABLE = "—";

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return UNAVAILABLE;
  return digits === 0 ? integer.format(value) : oneDecimal.format(value);
}

export function convertAltitude(metres: number, unit: AltitudeUnit): number {
  return unit === "ft" ? metres * M_TO_FT : metres;
}

export function formatAltitude(metres: number | null | undefined, unit: AltitudeUnit): string {
  if (metres === null || metres === undefined) return UNAVAILABLE;
  return `${integer.format(Math.round(convertAltitude(metres, unit)))} ${unit}`;
}

export function convertSpeed(ms: number, unit: SpeedUnit): number {
  if (unit === "kt") return ms * MS_TO_KT;
  if (unit === "kmh") return ms * MS_TO_KMH;
  return ms * MS_TO_MPH;
}

const SPEED_LABEL: Record<SpeedUnit, string> = { kt: "kt", kmh: "km/h", mph: "mph" };

export function formatSpeed(ms: number | null | undefined, unit: SpeedUnit): string {
  if (ms === null || ms === undefined) return UNAVAILABLE;
  return `${integer.format(Math.round(convertSpeed(ms, unit)))} ${SPEED_LABEL[unit]}`;
}

export function formatVerticalRate(ms: number | null | undefined, unit: VerticalUnit): string {
  if (ms === null || ms === undefined) return UNAVAILABLE;
  const sign = ms > 0.05 ? "+" : "";
  if (unit === "fpm") return `${sign}${integer.format(Math.round(ms * M_TO_FT * 60))} ft/min`;
  return `${sign}${oneDecimal.format(ms)} m/s`;
}

export function formatDistance(km: number | null | undefined, unit: DistanceUnit): string {
  if (km === null || km === undefined) return UNAVAILABLE;
  const value = unit === "km" ? km : unit === "nm" ? km * KM_TO_NM : km * KM_TO_MI;
  return `${value < 10 ? oneDecimal.format(value) : integer.format(Math.round(value))} ${unit}`;
}

export function formatTemperature(celsius: number | null | undefined, unit: TemperatureUnit): string {
  if (celsius === null || celsius === undefined) return UNAVAILABLE;
  return unit === "c" ? `${integer.format(celsius)} °C` : `${integer.format(celsius * 1.8 + 32)} °F`;
}

export function formatHeading(degrees: number | null | undefined): string {
  if (degrees === null || degrees === undefined) return UNAVAILABLE;
  return `${String(Math.round(degrees) % 360).padStart(3, "0")}°`;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function compassPoint(degrees: number | null | undefined): string {
  if (degrees === null || degrees === undefined) return "";
  return COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

export function formatCoordinate(value: number | null | undefined, axis: "lat" | "lon"): string {
  if (value === null || value === undefined) return UNAVAILABLE;
  const hemisphere = axis === "lat" ? (value >= 0 ? "N" : "S") : value >= 0 ? "E" : "W";
  return `${Math.abs(value).toFixed(4)}° ${hemisphere}`;
}

/** "12 s ago", "4 min ago", "3 h ago" relative to `now` (unix seconds). */
export function formatAge(epochSeconds: number | null | undefined, now: number): string {
  if (!epochSeconds) return UNAVAILABLE;
  const delta = Math.max(0, Math.round(now - epochSeconds));
  if (delta < 60) return `${delta} s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)} min ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)} h ago`;
  return `${Math.floor(delta / 86400)} d ago`;
}

export function formatUtcTime(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return UNAVAILABLE;
  return `${new Date(epochSeconds * 1000).toISOString().slice(11, 16)} UTC`;
}

export function formatUtcDateTime(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return UNAVAILABLE;
  const iso = new Date(epochSeconds * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
