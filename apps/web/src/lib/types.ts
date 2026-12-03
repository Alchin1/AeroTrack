/** Types mirroring the AeroTrack API (see the FastAPI OpenAPI schema at /docs). */

export type FeedState = "live" | "stale" | "unavailable" | "demo";

export interface FeedStatus {
  state: FeedState;
  source: string;
  attribution: string;
  data_time: number | null;
  fetched_at: number | null;
  age_seconds: number | null;
  refresh_interval_seconds: number;
  stale_after_seconds: number;
  last_attempt_at: number | null;
  last_error: string | null;
  consecutive_failures: number;
  next_attempt_at: number | null;
  aircraft_count: number;
  authenticated: boolean;
}

/** Normalized aircraft state. SI units: metres, metres/second, degrees. */
export interface Aircraft {
  icao24: string;
  callsign: string | null;
  origin_country: string | null;
  longitude: number;
  latitude: number;
  baro_altitude: number | null;
  geo_altitude: number | null;
  velocity: number | null;
  true_track: number | null;
  vertical_rate: number | null;
  on_ground: boolean;
  squawk: string | null;
  category: number | null;
  time_position: number | null;
  last_contact: number | null;
  position_source: number | null;
}

export interface AircraftFeed {
  status: FeedStatus;
  fields: string[];
  aircraft: unknown[][];
}

export interface AirportSummary {
  ident: string;
  code: string;
  icao: string | null;
  iata: string | null;
  name: string;
  type: "large" | "medium" | "small";
  lat: number;
  lon: number;
  elevation_ft: number | null;
  continent: string;
  country_code: string;
  country: string;
  region: string;
  municipality: string | null;
  scheduled_service: boolean;
  home_link: string | null;
  wikipedia_link: string | null;
  distance_km?: number;
}

export interface Runway {
  ident: string;
  length_ft: number | null;
  width_ft: number | null;
  surface: string | null;
  lighted: boolean;
  heading_deg: number | null;
}

export interface AirportDetails extends AirportSummary {
  runways: Runway[];
}

export interface RouteAirport {
  icao: string | null;
  iata: string | null;
  name: string | null;
  municipality: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface FlightRoute {
  callsign: string | null;
  callsign_iata: string | null;
  airline: { name: string | null; icao: string | null; iata: string | null; country?: string | null } | null;
  origin: RouteAirport | null;
  destination: RouteAirport | null;
}

export interface Registry {
  registration: string | null;
  type: string | null;
  icao_type: string | null;
  manufacturer: string | null;
  owner: string | null;
  owner_country: string | null;
  operator_code: string | null;
}

export interface Photo {
  src: string;
  width: number | null;
  height: number | null;
  link: string | null;
  photographer: string | null;
  source: string;
}

export interface Airline {
  icao: string;
  iata: string | null;
  name: string;
  callsign: string | null;
  country: string | null;
  active: boolean;
  live_count?: number;
}

export type FlightPhase = "ground" | "climbing" | "descending" | "level" | "unknown";

export interface AircraftDetails {
  icao24: string;
  tracked: boolean;
  state: (Aircraft & { phase: FlightPhase }) | null;
  status: FeedStatus;
  airline: (Airline & { source: string }) | null;
  registry: Registry | null;
  route: FlightRoute | null;
  photo: Photo | null;
  nearest_airport?: AirportSummary | null;
  sources: Record<string, boolean>;
}

export interface TrackPoint {
  time: number;
  latitude: number;
  longitude: number;
  altitude: number | null;
  velocity: number | null;
  true_track: number | null;
}

export interface Bin {
  bin: string;
  min: number;
  count: number;
}

export interface AnalyticsSummary {
  source: string;
  is_demo: boolean;
  data_time: number;
  totals: {
    tracked: number;
    airborne: number;
    on_ground: number;
    with_position: number;
    countries: number;
    airlines: number;
  };
  by_country: { country: string; count: number }[];
  by_region: { region: string; count: number }[];
  by_phase: { phase: FlightPhase; count: number }[];
  by_airline: { icao: string; name: string | null; count: number }[];
  altitude_histogram: Bin[];
  speed_histogram: Bin[];
  averages: { altitude_ft: number | null; speed_kt: number | null };
}

export interface TrendPoint {
  captured_at: string;
  data_time: number;
  source: string;
  total: number;
  airborne: number;
  on_ground: number;
  regions: Record<string, number>;
  avg_altitude_ft: number | null;
  avg_speed_kt: number | null;
}

export interface Metar {
  station: string | null;
  raw: string | null;
  observed_at: string | null;
  observed_epoch: number | null;
  temperature_c: number | null;
  dewpoint_c: number | null;
  wind_direction_deg: number | string | null;
  wind_speed_kt: number | null;
  wind_gust_kt: number | null;
  visibility: number | string | null;
  altimeter_hpa: number | null;
  weather: string | null;
  clouds: { cover: string; base: number | null }[];
  flight_category: string | null;
}

export interface AirportWeather {
  station: string;
  metar: Metar | null;
  taf: { raw: string | null; issued_at: string | null } | null;
  source: string;
}

export type TrafficActivity = "on_ground" | "approaching" | "departing" | "nearby";

export interface AirportTraffic {
  airport: AirportSummary;
  radius_km: number;
  status: FeedStatus;
  count: number;
  items: (Aircraft & { distance_km: number; activity: TrafficActivity; phase: FlightPhase })[];
  coverage?: CoverageAssessment;
}

export interface CoverageAssessment {
  level: "good" | "limited" | "none" | "unavailable";
  regional_aircraft: number;
  radius_nm: number;
  message: string;
}

export interface AirportFlight {
  icao24: string | null;
  callsign: string | null;
  departure_airport: string | null;
  arrival_airport: string | null;
  first_seen: number | null;
  last_seen: number | null;
}

export interface AirportFlights {
  airport: string;
  window: { begin: number; end: number };
  arrivals: AirportFlight[];
  departures: AirportFlight[];
  source: string;
}

export interface SearchResults {
  query: string;
  aircraft: {
    icao24: string;
    callsign: string | null;
    origin_country: string | null;
    on_ground: boolean;
    latitude: number | null;
    longitude: number | null;
    altitude: number | null;
  }[];
  airports: AirportSummary[];
  airlines: Airline[];
}

export interface PlatformStatus {
  feed: FeedStatus;
  capabilities: {
    airport_flights: boolean;
    position_history: boolean;
    position_retention_minutes: number;
    demo_mode: boolean;
    regional_traffic?: boolean;
    airport_schedules?: boolean;
    airport_schedules_pending?: boolean;
  };
  server_time: number;
}

export interface PlaybackFrame {
  at: number;
  count: number;
  items: {
    icao24: string;
    callsign: string | null;
    latitude: number;
    longitude: number;
    altitude: number | null;
    velocity: number | null;
    true_track: number | null;
    time: number;
  }[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; request_id?: string };
}
