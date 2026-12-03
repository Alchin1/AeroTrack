import { describe, expect, it } from "vitest";
import {
  compassPoint,
  formatAge,
  formatAltitude,
  formatCoordinate,
  formatDistance,
  formatHeading,
  formatSpeed,
  formatTemperature,
  formatUtcTime,
  formatVerticalRate,
  UNAVAILABLE,
} from "./units";

describe("unit formatting", () => {
  it("formats altitude in feet and metres", () => {
    expect(formatAltitude(10_668, "ft")).toBe("35,000 ft");
    expect(formatAltitude(10_668, "m")).toBe("10,668 m");
    expect(formatAltitude(null, "ft")).toBe(UNAVAILABLE);
  });

  it("formats speed", () => {
    expect(formatSpeed(100, "kt")).toBe("194 kt");
    expect(formatSpeed(100, "kmh")).toBe("360 km/h");
    expect(formatSpeed(100, "mph")).toBe("224 mph");
    expect(formatSpeed(undefined, "kt")).toBe(UNAVAILABLE);
  });

  it("formats vertical rate with sign", () => {
    expect(formatVerticalRate(5.08, "fpm")).toBe("+1,000 ft/min");
    expect(formatVerticalRate(-5.08, "fpm")).toBe("-1,000 ft/min");
    expect(formatVerticalRate(0, "ms")).toBe("0 m/s");
  });

  it("formats distance", () => {
    expect(formatDistance(100, "km")).toBe("100 km");
    expect(formatDistance(100, "nm")).toBe("54 nm");
    expect(formatDistance(5, "mi")).toBe("3.1 mi");
  });

  it("formats temperature", () => {
    expect(formatTemperature(20, "c")).toBe("20 °C");
    expect(formatTemperature(20, "f")).toBe("68 °F");
  });

  it("formats headings and compass points", () => {
    expect(formatHeading(5)).toBe("005°");
    expect(formatHeading(359.6)).toBe("000°");
    expect(compassPoint(90)).toBe("E");
    expect(compassPoint(-45)).toBe("NW");
    expect(compassPoint(null)).toBe("");
  });

  it("formats coordinates with hemispheres", () => {
    expect(formatCoordinate(51.4706, "lat")).toBe("51.4706° N");
    expect(formatCoordinate(-0.4619, "lon")).toBe("0.4619° W");
  });

  it("formats relative ages and UTC times", () => {
    expect(formatAge(100, 130)).toBe("30 s ago");
    expect(formatAge(100, 100 + 300)).toBe("5 min ago");
    expect(formatAge(100, 100 + 7200)).toBe("2 h ago");
    expect(formatAge(null, 100)).toBe(UNAVAILABLE);
    expect(formatUtcTime(0)).toBe(UNAVAILABLE);
    expect(formatUtcTime(1_796_255_400)).toBe("23:50 UTC");
  });
});
