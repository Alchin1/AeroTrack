"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef } from "react";
import { useApi } from "@/hooks/use-api";
import { MAP_STYLES } from "@/components/map/map-styles";
import { useTrafficFeed } from "@/hooks/use-traffic-feed";
import { altitudeOf, ALTITUDE_COLOR_STOPS } from "@/lib/aircraft";
import { getPreferences, resolveTheme } from "@/lib/preferences";
import { M_TO_FT } from "@/lib/units";
import { FeedStatusBadge } from "../map/feed-status";

maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

/**
 * Lightweight interactive globe for the homepage. Aircraft are drawn as small
 * circles (cheaper than icons) and the globe rotates slowly until the user
 * interacts with it.
 */
export default function MapPreview() {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const feed = useTrafficFeed();
  // Hosted deployments without the worldwide feed show the latest hub sample instead.
  const globalDown = !feed.loading && feed.aircraft.length === 0 && feed.status?.state === "unavailable";
  const hubs = useApi<{
    data_time: number | null;
    hubs?: number;
    positions: [number, number, number | null, boolean][];
  }>(globalDown ? "/api/v1/analytics/hubs/positions" : null, undefined, 300_000);
  const points = useMemo<Point[]>(
    () =>
      globalDown
        ? (hubs.data?.positions ?? []).filter((p) => !p[3]).map(([lon, lat, alt]) => [lon, lat, alt ?? 0])
        : feed.aircraft
            .filter((a) => !a.on_ground)
            .map((a) => [a.longitude, a.latitude, Math.round((altitudeOf(a) ?? 0) * M_TO_FT)]),
    [globalDown, hubs.data, feed.aircraft],
  );
  const aircraftRef = useRef(points);

  useEffect(() => {
    if (!ref.current) return;
    // Read the stored preference now; the first render uses the server default.
    const dark = resolveTheme(getPreferences().theme) === "dark";
    const map = new maplibregl.Map({
      container: ref.current,
      style: MAP_STYLES[dark ? "dark" : "light"].style,
      center: [-30, 32],
      zoom: 1.35,
      attributionControl: { compact: true },
      scrollZoom: false,
      dragRotate: false,
    });
    mapRef.current = map;
    map.on("style.load", () => {
      map.setProjection({ type: "globe" });
      map.addSource("aircraft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "aircraft",
        type: "circle",
        source: "aircraft",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 5, 2.6],
          "circle-color": [
            "interpolate",
            ["linear"],
            ["get", "alt"],
            ...ALTITUDE_COLOR_STOPS.flat(),
          ] as unknown as maplibregl.ExpressionSpecification,
          "circle-opacity": 0.9,
        },
      });
      draw(map, aircraftRef.current);
    });
    let interacting = false;
    const stop = () => (interacting = true);
    map.on("mousedown", stop);
    map.on("touchstart", stop);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const spin = setInterval(() => {
      if (interacting || reduceMotion || document.hidden) return;
      const center = map.getCenter();
      map.easeTo({ center: [center.lng + 1.2, center.lat], duration: 1000, easing: (t) => t });
    }, 1000);
    return () => {
      clearInterval(spin);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    aircraftRef.current = points;
    if (mapRef.current) draw(mapRef.current, points);
  }, [points]);

  return (
    <div className="relative h-full w-full">
      <div ref={ref} className="h-full w-full" aria-label="Live air traffic globe preview" role="img" />
      <div className="pointer-events-none absolute top-3 left-3">
        {globalDown ? (
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface/95 px-3 py-1.5 text-[12px] shadow-panel backdrop-blur">
            <span className="size-2 rounded-full bg-success" aria-hidden />
            <span className="font-medium text-fg">Sampled</span>
            <span className="tabular text-muted">
              {points.length.toLocaleString()} aircraft near {hubs.data?.hubs ?? 8} hubs
            </span>
            <span className="text-subtle">adsb.lol</span>
          </div>
        ) : (
          <FeedStatusBadge status={feed.status} error={feed.error} count={feed.aircraft.length} />
        )}
      </div>
    </div>
  );
}

/** [longitude, latitude, altitude in feet] */
type Point = [number, number, number];

function draw(map: maplibregl.Map, points: Point[]) {
  const source = map.getSource("aircraft") as maplibregl.GeoJSONSource | undefined;
  if (!source) return; // drawn from the style.load handler once the source exists
  source.setData({
    type: "FeatureCollection",
    features: points.map(([lon, lat, alt]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { alt },
    })),
  });
}
