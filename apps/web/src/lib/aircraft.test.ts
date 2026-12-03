import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  airlineDesignator,
  altitudeColor,
  decodeFeed,
  DEFAULT_FILTERS,
  destinationPoint,
  extrapolate,
  flightPhase,
  greatCircle,
  haversineKm,
  matchesFilters,
  MAX_EXTRAPOLATION_SECONDS,
} from "./aircraft";
import { regionalCell } from "@/hooks/use-regional-traffic";
import type { Aircraft, AircraftFeed } from "./types";

const FIELDS = [
  "icao24",
  "callsign",
  "origin_country",
  "longitude",
  "latitude",
  "baro_altitude",
  "geo_altitude",
  "velocity",
  "true_track",
  "vertical_rate",
  "on_ground",
  "squawk",
  "category",
  "time_position",
  "last_contact",
  "position_source",
];

function aircraft(overrides: Partial<Aircraft> = {}): Aircraft {
  return {
    icao24: "4ca87c",
    callsign: "BAW117",
    origin_country: "United Kingdom",
    longitude: 0,
    latitude: 51,
    baro_altitude: 10_000,
    geo_altitude: 10_100,
    velocity: 230,
    true_track: 90,
    vertical_rate: 0,
    on_ground: false,
    squawk: "1234",
    category: null,
    time_position: 1_000,
    last_contact: 1_000,
    position_source: 0,
    ...overrides,
  };
}

describe("decodeFeed", () => {
  it("maps columnar rows to objects and skips rows without a position", () => {
    const feed = {
      status: {} as AircraftFeed["status"],
      fields: FIELDS,
      aircraft: [
        [
          "abc123",
          "DAL42",
          "United States",
          -73.9,
          40.7,
          11000,
          11100,
          240,
          45,
          0,
          false,
          null,
          null,
          1,
          1,
          0,
        ],
        ["def456", null, null, null, null, null, null, null, null, null, true, null, null, null, null, null],
      ],
    } satisfies AircraftFeed;
    const decoded = decodeFeed(feed);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]).toMatchObject({
      icao24: "abc123",
      callsign: "DAL42",
      latitude: 40.7,
      on_ground: false,
    });
  });

  it("tolerates a different column order", () => {
    const fields = [...FIELDS].reverse();
    const row = ["4ca87c", "BAW1", "UK", 1, 2, 3, 4, 5, 6, 7, false, null, null, 9, 9, 0].reverse();
    expect(decodeFeed({ status: {} as AircraftFeed["status"], fields, aircraft: [row] })[0].latitude).toBe(2);
  });
});

describe("airlineDesignator", () => {
  it.each([
    ["BAW117", "BAW"],
    ["ual1", "UAL"],
    ["N123AB", null],
    ["GABCD", null],
    [null, null],
    ["AB1", null],
  ])("%s -> %s", (callsign, expected) => {
    expect(airlineDesignator(callsign)).toBe(expected);
  });
});

describe("geodesy", () => {
  it("computes great-circle distance", () => {
    expect(haversineKm(51.47, -0.46, 40.64, -73.78)).toBeCloseTo(5540, -2);
  });

  it("moves a point east along the equator", () => {
    const [lat, lon] = destinationPoint(0, 0, 90, 111_195);
    expect(lat).toBeCloseTo(0, 5);
    expect(lon).toBeCloseTo(1, 2);
  });

  it("keeps great-circle paths continuous across the antimeridian", () => {
    const path = greatCircle([35.55, 139.78], [33.94, -118.41], 32);
    for (let i = 1; i < path.length; i++) {
      expect(Math.abs(path[i][0] - path[i - 1][0])).toBeLessThan(20);
    }
    expect(path[0]).toEqual([expect.closeTo(139.78, 3), expect.closeTo(35.55, 3)]);
  });
});

describe("extrapolate", () => {
  it("does not move aircraft on the ground or without speed", () => {
    expect(extrapolate(aircraft({ on_ground: true }), 1_100)).toEqual([51, 0]);
    expect(extrapolate(aircraft({ velocity: null }), 1_100)).toEqual([51, 0]);
    expect(extrapolate(aircraft({ true_track: null }), 1_100)).toEqual([51, 0]);
  });

  it("moves along the track by speed × elapsed time", () => {
    const [lat, lon] = extrapolate(aircraft(), 1_060);
    expect(lat).toBeCloseTo(51, 2);
    expect(haversineKm(51, 0, lat, lon)).toBeCloseTo(13.8, 1);
    expect(lon).toBeGreaterThan(0);
  });

  it("caps extrapolation so stale data does not drift far", () => {
    const capped = extrapolate(aircraft(), 1_000 + MAX_EXTRAPOLATION_SECONDS);
    const beyond = extrapolate(aircraft(), 1_000 + MAX_EXTRAPOLATION_SECONDS * 10);
    expect(beyond).toEqual(capped);
  });

  it("never extrapolates backwards in time", () => {
    expect(extrapolate(aircraft(), 500)).toEqual([51, 0]);
  });
});

describe("filters", () => {
  it("default filters match everything", () => {
    expect(matchesFilters(aircraft(), DEFAULT_FILTERS)).toBe(true);
    expect(matchesFilters(aircraft({ on_ground: true }), DEFAULT_FILTERS)).toBe(true);
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
  });

  it("filters by altitude in feet", () => {
    const filters = { ...DEFAULT_FILTERS, altitudeMin: 30_000, altitudeMax: 35_000 };
    expect(matchesFilters(aircraft({ baro_altitude: 10_000 }), filters)).toBe(true); // 32,808 ft
    expect(matchesFilters(aircraft({ baro_altitude: 12_000 }), filters)).toBe(false); // 39,370 ft
    expect(matchesFilters(aircraft({ baro_altitude: null, geo_altitude: null }), filters)).toBe(false);
    expect(activeFilterCount(filters)).toBe(1);
  });

  it("filters by speed, airline, country, status, category and squawk", () => {
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, speedMin: 500 })).toBe(false);
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, airline: "baw" })).toBe(true);
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, airline: "DAL" })).toBe(false);
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, country: "France" })).toBe(false);
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, showAirborne: false })).toBe(false);
    expect(matchesFilters(aircraft(), { ...DEFAULT_FILTERS, categories: [6] })).toBe(false);
    expect(matchesFilters(aircraft({ category: 6 }), { ...DEFAULT_FILTERS, categories: [6] })).toBe(true);
    expect(matchesFilters(aircraft({ squawk: "7700" }), { ...DEFAULT_FILTERS, squawk: "7700" })).toBe(true);
  });

  it("ignores altitude limits for ground traffic", () => {
    const filters = { ...DEFAULT_FILTERS, altitudeMin: 10_000 };
    expect(matchesFilters(aircraft({ on_ground: true, baro_altitude: null }), filters)).toBe(true);
  });
});

describe("altitudeColor", () => {
  it("uses grey for unknown altitude and steps up through the bands", () => {
    expect(altitudeColor(null)).toBe("#8a97ad");
    expect(altitudeColor(0)).not.toBe(altitudeColor(38_000));
  });
});

describe("flightPhase", () => {
  it("classifies by vertical rate with the API's threshold", () => {
    expect(flightPhase(aircraft({ on_ground: true }))).toBe("ground");
    expect(flightPhase(aircraft({ vertical_rate: 3 }))).toBe("climbing");
    expect(flightPhase(aircraft({ vertical_rate: -3 }))).toBe("descending");
    expect(flightPhase(aircraft({ vertical_rate: 0.5 }))).toBe("level");
    expect(flightPhase(aircraft({ vertical_rate: null }))).toBe("unknown");
  });
});

describe("regionalCell", () => {
  it("snaps nearby positions to the same 2-degree cell as the server", () => {
    expect(regionalCell(51.2, -0.3)).toBe(regionalCell(51.9, -0.9));
    expect(regionalCell(51.2, -0.3)).toBe("51.0,-1.0");
    expect(regionalCell(-89.9, 179.9)).toBe("-89.0,179.0");
  });
});
