"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap, MapGeoJSONFeature } from "maplibre-gl";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { extrapolate } from "@/lib/aircraft";
import type { Preferences } from "@/lib/preferences";
import type { Aircraft } from "@/lib/types";
import { formatNumber } from "@/lib/units";
import {
  aircraftFeatures,
  installOverlays,
  LAYERS,
  setLayerVisibility,
  setSourceData,
  SOURCES,
} from "./map-layers";
import { MAP_STYLES } from "./map-styles";

export interface MapView {
  longitude: number;
  latitude: number;
  zoom: number;
}

export interface LiveMapHandle {
  flyTo: (longitude: number, latitude: number, zoom?: number) => void;
  fitPoints: (points: [number, number][]) => void;
  zoomBy: (delta: number) => void;
  getBounds: () => { west: number; south: number; east: number; north: number } | null;
}

export interface AirportPoint {
  code: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
}

interface LiveMapProps {
  aircraft: Aircraft[];
  airports: AirportPoint[];
  preferences: Preferences;
  initialView: MapView;
  selectedIcao: string | null;
  trail: [number, number][];
  route: [number, number][];
  /** When true positions are drawn exactly as recorded (playback), without extrapolation. */
  frozen: boolean;
  onSelectAircraft: (icao24: string | null) => void;
  onSelectAirport: (code: string) => void;
  onViewChange?: (view: MapView) => void;
  onReady?: () => void;
}

// MapLibre's worker is served from /public (see scripts/copy-maplibre-worker.mjs).
maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function tickInterval(zoom: number): number {
  if (zoom < 3.5) return 3000;
  if (zoom < 6) return 1500;
  return 500;
}

export const LiveMap = forwardRef<LiveMapHandle, LiveMapProps>(function LiveMap(props, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const styleIdRef = useRef(props.preferences.mapStyle);
  const clusterRef = useRef(props.preferences.clusterAircraft);

  useImperativeHandle(ref, () => ({
    flyTo(longitude, latitude, zoom) {
      mapRef.current?.flyTo({
        center: [longitude, latitude],
        zoom: zoom ?? Math.max(mapRef.current.getZoom(), 7),
        essential: true,
        duration: 1400,
      });
    },
    fitPoints(points) {
      const map = mapRef.current;
      if (!map || points.length === 0) return;
      const bounds = new maplibregl.LngLatBounds(points[0], points[0]);
      for (const p of points) bounds.extend(p);
      map.fitBounds(bounds, {
        padding: { top: 80, bottom: 80, left: 80, right: 440 },
        maxZoom: 8,
        duration: 1200,
      });
    },
    zoomBy(delta) {
      const map = mapRef.current;
      if (map) map.easeTo({ zoom: map.getZoom() + delta, duration: 250 });
    },
    getBounds() {
      const map = mapRef.current;
      if (!map) return null;
      const b = map.getBounds();
      return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
    },
  }));

  // ---------------------------------------------------------------- lifecycle
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const { preferences, initialView } = propsRef.current;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLES[preferences.mapStyle].style,
      center: [initialView.longitude, initialView.latitude],
      zoom: initialView.zoom,
      minZoom: 1,
      maxZoom: 16,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      dragRotate: true,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: false },
        trackUserLocation: false,
      }),
      "bottom-right",
    );
    map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");

    const onStyleLoad = () => {
      const p = propsRef.current.preferences;
      map.setProjection({ type: p.projection });
      installOverlays(map, {
        dark: MAP_STYLES[p.mapStyle].dark,
        cluster: p.clusterAircraft,
        showLabels: p.showLabels,
        showAirports: p.showAirports,
        showHeatmap: p.showHeatmap,
      });
      readyRef.current = true;
      pushStaticData(map);
      renderAircraft(map);
      propsRef.current.onReady?.();
    };
    map.on("style.load", onStyleLoad);

    // Interactions
    const hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      maxWidth: "240px",
    });
    map.on("click", LAYERS.aircraft, (event) => {
      const feature = event.features?.[0] as MapGeoJSONFeature | undefined;
      const icao = feature?.properties?.icao24 as string | undefined;
      if (icao) propsRef.current.onSelectAircraft(icao);
    });
    map.on("click", LAYERS.clusters, async (event) => {
      const feature = event.features?.[0];
      const source = map.getSource(SOURCES.aircraft) as maplibregl.GeoJSONSource | undefined;
      if (!feature || !source) return;
      const zoom = await source.getClusterExpansionZoom(feature.properties?.cluster_id as number);
      map.easeTo({ center: (feature.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
    });
    map.on("click", LAYERS.airportDots, (event) => {
      const code = event.features?.[0]?.properties?.code as string | undefined;
      if (code) propsRef.current.onSelectAirport(code);
    });
    for (const layer of [LAYERS.aircraft, LAYERS.clusters, LAYERS.airportDots]) {
      map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });
    }
    map.on("mousemove", LAYERS.aircraft, (event) => {
      const props = event.features?.[0]?.properties;
      if (!props) return;
      const altitude =
        props.gnd === 1
          ? "On ground"
          : props.alt != null
            ? `${formatNumber(props.alt)} ft`
            : "Altitude unavailable";
      hoverPopup
        .setLngLat(event.lngLat)
        .setHTML(
          `<div style="font-size:12px;line-height:1.35"><strong>${escapeHtml(String(props.cs ?? props.icao24).toUpperCase())}</strong><br/><span style="opacity:.7">${altitude}</span></div>`,
        )
        .addTo(map);
    });
    map.on("mousemove", LAYERS.airportDots, (event) => {
      const props = event.features?.[0]?.properties;
      if (!props) return;
      hoverPopup
        .setLngLat(event.lngLat)
        .setHTML(
          `<div style="font-size:12px"><strong>${escapeHtml(String(props.code))}</strong> · ${escapeHtml(String(props.name))}</div>`,
        )
        .addTo(map);
    });
    map.on("moveend", () => {
      const center = map.getCenter();
      propsRef.current.onViewChange?.({ longitude: center.lng, latitude: center.lat, zoom: map.getZoom() });
      renderAircraft(map);
    });

    // Render loop: dead-reckon positions on a zoom-dependent cadence.
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      if (readyRef.current && !document.hidden) renderAircraft(map);
      timer = setTimeout(loop, tickInterval(map.getZoom()));
    };
    timer = setTimeout(loop, 1000);

    return () => {
      clearTimeout(timer);
      readyRef.current = false;
      hoverPopup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  function pushStaticData(map: MapLibreMap) {
    const { airports, trail, route } = propsRef.current;
    setSourceData(map, SOURCES.airports, {
      type: "FeatureCollection",
      features: airports.map((a) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [a.lon, a.lat] },
        properties: { code: a.code, name: a.name, type: a.type },
      })),
    });
    setSourceData(map, SOURCES.trail, lineFeature(trail));
    setSourceData(map, SOURCES.route, lineFeature(route));
  }

  function renderAircraft(map: MapLibreMap) {
    if (!readyRef.current) return;
    const { aircraft, frozen, selectedIcao, preferences } = propsRef.current;
    const now = frozen ? 0 : Date.now() / 1000;
    const zoom = map.getZoom();
    // At regional zooms only the visible area (plus margin) is rebuilt each tick.
    let bounds = null;
    if (zoom >= 5 && preferences.projection === "mercator") {
      const b = map.getBounds();
      const padLon = (b.getEast() - b.getWest()) * 0.25;
      const padLat = (b.getNorth() - b.getSouth()) * 0.25;
      bounds = {
        west: b.getWest() - padLon,
        east: b.getEast() + padLon,
        south: b.getSouth() - padLat,
        north: b.getNorth() + padLat,
      };
    }
    const data = aircraftFeatures(aircraft, now, bounds);
    setSourceData(map, SOURCES.aircraft, data);
    if (preferences.showHeatmap) setSourceData(map, SOURCES.heat, data);

    const selected = selectedIcao ? aircraft.find((a) => a.icao24 === selectedIcao) : undefined;
    if (selected) {
      const [lat, lon] = frozen ? [selected.latitude, selected.longitude] : extrapolate(selected, now);
      setSourceData(map, SOURCES.selected, {
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {},
      });
      const { trail } = propsRef.current;
      if (trail.length) setSourceData(map, SOURCES.trail, lineFeature([...trail, [lon, lat]]));
    } else {
      setSourceData(map, SOURCES.selected, EMPTY);
    }
  }

  // --------------------------------------------------------------- reactions
  const { aircraft, airports, trail, route, selectedIcao, frozen } = props;
  useEffect(() => {
    const map = mapRef.current;
    if (map && readyRef.current) renderAircraft(map);
  }, [aircraft, selectedIcao, frozen]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && readyRef.current) pushStaticData(map);
  }, [airports, trail, route]);

  const { mapStyle, projection, clusterAircraft, showLabels, showAirports, showHeatmap } = props.preferences;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const styleChanged = styleIdRef.current !== mapStyle;
    const clusterChanged = clusterRef.current !== clusterAircraft;
    styleIdRef.current = mapStyle;
    clusterRef.current = clusterAircraft;
    if (styleChanged || clusterChanged) {
      readyRef.current = false;
      // Reloading the style re-runs the style.load handler, which reinstalls overlays.
      map.setStyle(MAP_STYLES[mapStyle].style, { diff: false });
      return;
    }
    if (!readyRef.current) return;
    map.setProjection({ type: projection });
    setLayerVisibility(map, [LAYERS.labels], showLabels);
    setLayerVisibility(map, [LAYERS.airportDots, LAYERS.airportLabels], showAirports);
    setLayerVisibility(map, [LAYERS.heatmap], showHeatmap);
    renderAircraft(map);
  }, [mapStyle, projection, clusterAircraft, showLabels, showAirports, showHeatmap]);

  // MapLibre sets `position: relative` on its container, so size it via a wrapper.
  return (
    <div className="absolute inset-0 bg-[var(--map-bg)]">
      <div ref={containerRef} className="h-full w-full" role="region" aria-label="Live aircraft map" />
    </div>
  );
});

function lineFeature(points: [number, number][]): GeoJSON.Feature | GeoJSON.FeatureCollection {
  if (points.length < 2) return EMPTY;
  return { type: "Feature", geometry: { type: "LineString", coordinates: points }, properties: {} };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
