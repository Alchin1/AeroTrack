"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useEffect, useRef } from "react";
import { MAP_STYLES } from "@/components/map/map-styles";
import { useTrafficFeed } from "@/hooks/use-traffic-feed";
import { altitudeOf, ALTITUDE_COLOR_STOPS } from "@/lib/aircraft";
import { resolveTheme, usePreferences } from "@/lib/preferences";
import type { Aircraft } from "@/lib/types";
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
  const aircraftRef = useRef(feed.aircraft);
  const { theme } = usePreferences();
  const dark = resolveTheme(theme) === "dark";

  useEffect(() => {
    if (!ref.current) return;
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
    // The basemap is chosen once per mount; theme changes remount via key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    aircraftRef.current = feed.aircraft;
    if (mapRef.current) draw(mapRef.current, feed.aircraft);
  }, [feed.aircraft]);

  return (
    <div className="relative h-full w-full">
      <div ref={ref} className="h-full w-full" aria-label="Live air traffic globe preview" role="img" />
      <div className="pointer-events-none absolute top-3 left-3">
        <FeedStatusBadge status={feed.status} error={feed.error} count={feed.aircraft.length} />
      </div>
    </div>
  );
}

function draw(map: maplibregl.Map, aircraft: Aircraft[]) {
  const source = map.getSource("aircraft") as maplibregl.GeoJSONSource | undefined;
  if (!source) return; // drawn from the style.load handler once the source exists
  source.setData({
    type: "FeatureCollection",
    features: aircraft
      .filter((a) => !a.on_ground)
      .map((a) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [a.longitude, a.latitude] },
        properties: { alt: Math.round((altitudeOf(a) ?? 0) * M_TO_FT) },
      })),
  });
}
