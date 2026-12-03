import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { describeFeed } from "@/components/map/feed-status";
import { FilterPanel } from "@/components/map/filter-panel";
import { detectAlertEvent } from "@/components/my-flights/use-flight-alerts";
import { DataRow } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { pollIntervalFor } from "@/hooks/use-traffic-feed";
import { DEFAULT_FILTERS } from "@/lib/aircraft";
import type { Aircraft, FeedStatus } from "@/lib/types";

const status = (overrides: Partial<FeedStatus> = {}): FeedStatus => ({
  state: "live",
  source: "opensky",
  attribution: "OpenSky",
  data_time: 1_000,
  fetched_at: 1_001,
  age_seconds: 5,
  refresh_interval_seconds: 90,
  stale_after_seconds: 225,
  last_attempt_at: 1_001,
  last_error: null,
  consecutive_failures: 0,
  next_attempt_at: null,
  aircraft_count: 2,
  authenticated: true,
  ...overrides,
});

const aircraft = (overrides: Partial<Aircraft>): Aircraft => ({
  icao24: "abc123",
  callsign: "DAL42",
  origin_country: "United States",
  longitude: 0,
  latitude: 0,
  baro_altitude: 10_000,
  geo_altitude: null,
  velocity: 200,
  true_track: 0,
  vertical_rate: 0,
  on_ground: false,
  squawk: null,
  category: null,
  time_position: 1,
  last_contact: 1,
  position_source: 0,
  ...overrides,
});

describe("DataRow", () => {
  it("labels missing values as unavailable instead of inventing them", () => {
    render(
      <dl>
        <DataRow label="Registration" value={null} />
        <DataRow label="Squawk" value="7000" />
      </dl>,
    );
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByText("7000")).toBeInTheDocument();
  });
});

describe("EmptyState", () => {
  it("renders title, description and action", () => {
    render(<EmptyState title="Nothing here" description="Try again later" action={<button>Retry</button>} />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("describeFeed", () => {
  it("describes live, stale, demo and unavailable feeds", () => {
    expect(describeFeed(status(), null, 1_030).state).toBe("live");
    expect(describeFeed(status(), null, 1_030).detail).toBe("Updated 30 s ago");
    expect(describeFeed(status({ state: "stale", last_error: "HTTP 503" }), null, 1_600).detail).toContain(
      "HTTP 503",
    );
    expect(describeFeed(status({ state: "demo" }), null, 1_030).detail).toMatch(/not real/);
    expect(describeFeed(null, "Network down", 0).state).toBe("unavailable");
  });

  it("marks the data as stale when the browser loses the API connection", () => {
    const result = describeFeed(status(), "Unable to reach the AeroTrack API.", 1_100);
    expect(result.state).toBe("stale");
    expect(result.detail).toMatch(/Connection lost/);
  });
});

describe("pollIntervalFor", () => {
  it("polls a third of the server refresh interval within bounds", () => {
    expect(pollIntervalFor(null)).toBe(10_000);
    expect(pollIntervalFor(status({ refresh_interval_seconds: 90 }))).toBe(30_000);
    expect(pollIntervalFor(status({ refresh_interval_seconds: 900 }))).toBe(60_000);
    expect(pollIntervalFor(status({ refresh_interval_seconds: 10 }))).toBe(10_000);
  });
});

describe("detectAlertEvent", () => {
  it("detects appearance, take-off and landing", () => {
    expect(detectAlertEvent(undefined, aircraft({}))).toBe("appeared");
    expect(detectAlertEvent(aircraft({ on_ground: true }), aircraft({}))).toBe("took_off");
    expect(detectAlertEvent(aircraft({}), aircraft({ on_ground: true }))).toBe("landed");
    expect(detectAlertEvent(aircraft({}), aircraft({}))).toBeNull();
    expect(detectAlertEvent(aircraft({}), undefined)).toBeNull();
  });
});

describe("FilterPanel", () => {
  it("reports how many aircraft match and updates the airline filter", () => {
    const onChange = vi.fn();
    render(
      <FilterPanel
        filters={DEFAULT_FILTERS}
        onChange={onChange}
        aircraft={[aircraft({}), aircraft({ icao24: "def456", origin_country: "France" })]}
        matchCount={1}
      />,
    );
    expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 1 of 2 aircraft");
    fireEvent.change(screen.getByLabelText(/Airline/), { target: { value: "baw1" } });
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_FILTERS, airline: "BAW" });
    expect(screen.getByRole("option", { name: "France (1)" })).toBeInTheDocument();
  });
});
