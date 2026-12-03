"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { getPreferences, resolveTheme } from "@/lib/preferences";
import type { Aircraft } from "@/lib/types";
import { aircraftFeatures, installOverlays, LAYERS, setSourceData, SOURCES } from "./map-layers";
import { MAP_STYLES } from "./map-styles";

maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

/**
 * Compact map of aircraft around a point (airport pages). Selecting an aircraft
 * opens it on the full live map.
 */
export default function TrafficMap({
  center,
  zoom = 8.5,
  aircraft,
  marker,
  trail,
  label,
}: {
  center: [number, number];
  zoom?: number;
  aircraft: Aircraft[];
  marker?: { code: string; name: string };
  /** Recorded positions as [lon, lat], drawn as a trail ending at the current position. */
  trail?: [number, number][];
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const aircraftRef = useRef(aircraft);
  const trailRef = useRef(trail);
  const router = useRouter();

  useEffect(() => {
    if (!ref.current) return;
    // Read the stored preference now; the first render uses the server default.
    const dark = resolveTheme(getPreferences().theme) === "dark";
    const map = new maplibregl.Map({
      container: ref.current,
      style: MAP_STYLES[dark ? "dark" : "light"].style,
      center,
      zoom,
      attributionControl: { compact: true },
      cooperativeGestures: true,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("style.load", () => {
      installOverlays(map, {
        dark,
        cluster: false,
        showLabels: true,
        showAirports: true,
        showHeatmap: false,
      });
      if (marker) {
        setSourceData(map, SOURCES.airports, {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: center },
              properties: { code: marker.code, name: marker.name, type: "large" },
            },
          ],
        });
      }
      setSourceData(map, SOURCES.aircraft, aircraftFeatures(aircraftRef.current, Date.now() / 1000));
      if (trailRef.current && trailRef.current.length > 1) {
        setSourceData(map, SOURCES.trail, {
          type: "Feature",
          geometry: { type: "LineString", coordinates: trailRef.current },
          properties: {},
        });
      }
    });
    map.on("click", LAYERS.aircraft, (event) => {
      const icao = event.features?.[0]?.properties?.icao24;
      if (icao) router.push(`/map?ac=${icao}`);
    });
    map.on("mouseenter", LAYERS.aircraft, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", LAYERS.aircraft, () => (map.getCanvas().style.cursor = ""));
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // The map is created once; data updates are applied in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    trailRef.current = trail;
    const map = mapRef.current;
    if (map?.getSource(SOURCES.trail) && trail && trail.length > 1) {
      setSourceData(map, SOURCES.trail, {
        type: "Feature",
        geometry: { type: "LineString", coordinates: trail },
        properties: {},
      });
    }
  }, [trail]);

  useEffect(() => {
    aircraftRef.current = aircraft;
    const map = mapRef.current;
    if (map?.getSource(SOURCES.aircraft)) {
      setSourceData(map, SOURCES.aircraft, aircraftFeatures(aircraft, Date.now() / 1000));
    }
  }, [aircraft]);

  return (
    <div className="relative h-full w-full bg-[var(--map-bg)]">
      <div ref={ref} className="h-full w-full" role="region" aria-label={label} />
    </div>
  );
}
