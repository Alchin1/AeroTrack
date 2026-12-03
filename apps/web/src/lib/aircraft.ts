import type { Aircraft, AircraftFeed, FlightPhase } from "./types";
import { M_TO_FT, MS_TO_KT } from "./units";

const EARTH_RADIUS_M = 6_371_008.8;

/** Decode the API's columnar payload into aircraft objects. */
export function decodeFeed(feed: AircraftFeed): Aircraft[] {
  const index = new Map(feed.fields.map((field, i) => [field, i]));
  const col = (name: string) => index.get(name) ?? -1;
  const c = {
    icao24: col("icao24"),
    callsign: col("callsign"),
    origin_country: col("origin_country"),
    longitude: col("longitude"),
    latitude: col("latitude"),
    baro_altitude: col("baro_altitude"),
    geo_altitude: col("geo_altitude"),
    velocity: col("velocity"),
    true_track: col("true_track"),
    vertical_rate: col("vertical_rate"),
    on_ground: col("on_ground"),
    squawk: col("squawk"),
    category: col("category"),
    time_position: col("time_position"),
    last_contact: col("last_contact"),
    position_source: col("position_source"),
  };
  const result: Aircraft[] = [];
  for (const row of feed.aircraft) {
    const lat = row[c.latitude] as number | null;
    const lon = row[c.longitude] as number | null;
    if (lat === null || lon === null || lat === undefined || lon === undefined) continue;
    result.push({
      icao24: row[c.icao24] as string,
      callsign: (row[c.callsign] as string | null) ?? null,
      origin_country: (row[c.origin_country] as string | null) ?? null,
      longitude: lon,
      latitude: lat,
      baro_altitude: (row[c.baro_altitude] as number | null) ?? null,
      geo_altitude: (row[c.geo_altitude] as number | null) ?? null,
      velocity: (row[c.velocity] as number | null) ?? null,
      true_track: (row[c.true_track] as number | null) ?? null,
      vertical_rate: (row[c.vertical_rate] as number | null) ?? null,
      on_ground: Boolean(row[c.on_ground]),
      squawk: (row[c.squawk] as string | null) ?? null,
      category: (row[c.category] as number | null) ?? null,
      time_position: (row[c.time_position] as number | null) ?? null,
      last_contact: (row[c.last_contact] as number | null) ?? null,
      position_source: (row[c.position_source] as number | null) ?? null,
    });
  }
  return result;
}

/** Flight phase from vertical rate, matching the API's ±1.5 m/s (≈300 ft/min) threshold. */
export function flightPhase(a: Pick<Aircraft, "on_ground" | "vertical_rate">): FlightPhase {
  if (a.on_ground) return "ground";
  if (a.vertical_rate === null) return "unknown";
  if (a.vertical_rate > 1.5) return "climbing";
  if (a.vertical_rate < -1.5) return "descending";
  return "level";
}

export function altitudeOf(a: Pick<Aircraft, "baro_altitude" | "geo_altitude">): number | null {
  return a.baro_altitude ?? a.geo_altitude ?? null;
}

/** ICAO airline designator from an airline-style callsign ("BAW117" → "BAW"). */
export function airlineDesignator(callsign: string | null | undefined): string | null {
  if (!callsign || callsign.length < 4) return null;
  return /^[A-Z]{3}\d/i.test(callsign) ? callsign.slice(0, 3).toUpperCase() : null;
}

/** Destination point given start, bearing (deg) and distance (m) on a sphere. */
export function destinationPoint(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceM: number,
): [number, number] {
  const δ = distanceM / EARTH_RADIUS_M;
  const θ = (bearingDeg * Math.PI) / 180;
  const φ1 = (lat * Math.PI) / 180;
  const λ1 = (lon * Math.PI) / 180;
  const sinφ2 = Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ);
  const φ2 = Math.asin(sinφ2);
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * sinφ2);
  const lon2 = (((((λ2 * 180) / Math.PI + 540) % 360) + 360) % 360) - 180;
  return [(φ2 * 180) / Math.PI, lon2];
}

/** Maximum time positions are extrapolated beyond the last report. */
export const MAX_EXTRAPOLATION_SECONDS = 180;

/**
 * Estimated current position by dead reckoning from the last reported position,
 * ground speed and track. Ground traffic and aircraft without speed/track are not
 * moved. Extrapolation is capped so stale data never drifts far from reality.
 */
export function extrapolate(a: Aircraft, nowSeconds: number): [number, number] {
  if (a.on_ground || !a.velocity || a.true_track === null || a.velocity < 1) {
    return [a.latitude, a.longitude];
  }
  const reported = a.time_position ?? a.last_contact;
  if (!reported) return [a.latitude, a.longitude];
  const elapsed = Math.min(Math.max(0, nowSeconds - reported), MAX_EXTRAPOLATION_SECONDS);
  if (elapsed === 0) return [a.latitude, a.longitude];
  return destinationPoint(a.latitude, a.longitude, a.true_track, a.velocity * elapsed);
}

/** Great-circle path between two points as [lon, lat] coordinates. */
export function greatCircle(from: [number, number], to: [number, number], segments = 64): [number, number][] {
  const [lat1, lon1] = from.map((v) => (v * Math.PI) / 180);
  const [lat2, lon2] = to.map((v) => (v * Math.PI) / 180);
  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2,
      ),
    );
  if (d === 0) return [[from[1], from[0]]];
  const points: [number, number][] = [];
  let previousLon: number | null = null;
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
    const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);
    let lon = (Math.atan2(y, x) * 180) / Math.PI;
    const lat = (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI;
    // Keep longitudes continuous across the antimeridian so lines render correctly.
    if (previousLon !== null) {
      while (lon - previousLon > 180) lon -= 360;
      while (lon - previousLon < -180) lon += 360;
    }
    previousLon = lon;
    points.push([lon, lat]);
  }
  return points;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dφ = (lat2 - lat1) * toRad;
  const dλ = (lon2 - lon1) * toRad;
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dλ / 2) ** 2;
  return (2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))) / 1000;
}

// ----------------------------------------------------------------- filtering

export interface AircraftFilters {
  /** Feet. */
  altitudeMin: number;
  altitudeMax: number;
  /** Knots. */
  speedMin: number;
  speedMax: number;
  showGround: boolean;
  showAirborne: boolean;
  airline: string;
  country: string;
  /** OpenSky emitter categories; empty = all (including unknown). */
  categories: number[];
  squawk: string;
}

export const ALTITUDE_LIMIT_FT = 50_000;
export const SPEED_LIMIT_KT = 700;

export const DEFAULT_FILTERS: AircraftFilters = {
  altitudeMin: 0,
  altitudeMax: ALTITUDE_LIMIT_FT,
  speedMin: 0,
  speedMax: SPEED_LIMIT_KT,
  showGround: true,
  showAirborne: true,
  airline: "",
  country: "",
  categories: [],
  squawk: "",
};

export function activeFilterCount(f: AircraftFilters): number {
  let n = 0;
  if (f.altitudeMin > 0 || f.altitudeMax < ALTITUDE_LIMIT_FT) n++;
  if (f.speedMin > 0 || f.speedMax < SPEED_LIMIT_KT) n++;
  if (!f.showGround || !f.showAirborne) n++;
  if (f.airline) n++;
  if (f.country) n++;
  if (f.categories.length) n++;
  if (f.squawk) n++;
  return n;
}

export function matchesFilters(a: Aircraft, f: AircraftFilters): boolean {
  if (a.on_ground ? !f.showGround : !f.showAirborne) return false;
  if (!a.on_ground && (f.altitudeMin > 0 || f.altitudeMax < ALTITUDE_LIMIT_FT)) {
    const alt = altitudeOf(a);
    if (alt === null) return false;
    const ft = alt * M_TO_FT;
    if (ft < f.altitudeMin) return false;
    if (f.altitudeMax < ALTITUDE_LIMIT_FT && ft > f.altitudeMax) return false;
  }
  if (f.speedMin > 0 || f.speedMax < SPEED_LIMIT_KT) {
    if (a.velocity === null) return false;
    const kt = a.velocity * MS_TO_KT;
    if (kt < f.speedMin) return false;
    if (f.speedMax < SPEED_LIMIT_KT && kt > f.speedMax) return false;
  }
  if (f.airline && airlineDesignator(a.callsign) !== f.airline.toUpperCase()) return false;
  if (f.country && a.origin_country !== f.country) return false;
  if (f.categories.length && (a.category === null || !f.categories.includes(a.category))) return false;
  if (f.squawk && a.squawk !== f.squawk) return false;
  return true;
}

/** OpenSky ADS-B emitter categories (only reported by some transponders). */
export const CATEGORY_LABELS: Record<number, string> = {
  2: "Light (< 7 t)",
  3: "Small (7–34 t)",
  4: "Large (34–136 t)",
  5: "High vortex large",
  6: "Heavy (> 136 t)",
  7: "High performance",
  8: "Rotorcraft",
  9: "Glider",
  10: "Lighter-than-air",
  11: "Parachutist",
  12: "Ultralight",
  14: "UAV",
  15: "Space vehicle",
  16: "Emergency vehicle",
  17: "Service vehicle",
};

export const EMERGENCY_SQUAWKS: Record<string, string> = {
  "7500": "Unlawful interference",
  "7600": "Radio failure",
  "7700": "General emergency",
};

export const POSITION_SOURCES: Record<number, string> = {
  0: "ADS-B",
  1: "ASTERIX",
  2: "MLAT",
  3: "FLARM",
};

/** Altitude band colours (feet) shared by the map layer and legend. */
export const ALTITUDE_COLOR_STOPS: [number, string][] = [
  [0, "#f2c14e"],
  [5_000, "#f39c4a"],
  [10_000, "#e8655b"],
  [20_000, "#c561c9"],
  [30_000, "#6f7cf5"],
  [40_000, "#3fb6e8"],
];

export function altitudeColor(feet: number | null): string {
  if (feet === null) return "#8a97ad";
  let color = ALTITUDE_COLOR_STOPS[0][1];
  for (const [stop, value] of ALTITUDE_COLOR_STOPS) if (feet >= stop) color = value;
  return color;
}
