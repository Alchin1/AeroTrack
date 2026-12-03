import "server-only";
import { cacheLife } from "next/cache";
import type { Airline, AirportDetails } from "./types";

const origin = () => (process.env.AEROTRACK_API_ORIGIN ?? "http://localhost:8000").replace(/\/$/, "");

/** Fetch JSON from the API on the server. Returns null for 404 and when the API is unreachable. */
async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${origin()}${path}`, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Airport reference data changes rarely, so it is cached for days. */
export async function getAirport(code: string): Promise<AirportDetails | null> {
  "use cache";
  cacheLife("days");
  if (!/^[A-Za-z0-9-]{2,10}$/.test(code)) return null;
  return getJson<AirportDetails>(`/api/v1/airports/${encodeURIComponent(code)}`);
}

export async function getAirline(icao: string): Promise<Airline | null> {
  "use cache";
  cacheLife("days");
  if (!/^[A-Za-z]{3}$/.test(icao)) return null;
  const data = await getJson<{ airline: Airline }>(`/api/v1/airlines/${icao.toUpperCase()}`);
  return data?.airline ?? null;
}
