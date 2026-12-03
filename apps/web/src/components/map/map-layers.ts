import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
} from "maplibre-gl";
import { AIRCRAFT_PATH } from "@/components/brand/logo";
import { altitudeOf, ALTITUDE_COLOR_STOPS, EMERGENCY_SQUAWKS, extrapolate } from "@/lib/aircraft";
import type { Aircraft } from "@/lib/types";
import { M_TO_FT } from "@/lib/units";
import { LABEL_FONT, LABEL_FONT_BOLD } from "./map-styles";

export const SOURCES = {
  aircraft: "aircraft",
  heat: "aircraft-heat",
  airports: "airports",
  trail: "selected-trail",
  route: "selected-route",
  selected: "selected-aircraft",
} as const;

export const LAYERS = {
  heatmap: "aircraft-heatmap",
  airportDots: "airport-dots",
  airportLabels: "airport-labels",
  route: "route-line",
  trail: "trail-line",
  clusters: "aircraft-clusters",
  clusterCount: "aircraft-cluster-count",
  aircraft: "aircraft-icons",
  labels: "aircraft-labels",
  selectedHalo: "selected-halo",
} as const;

const ICON_PLANE = "ac-plane";
const ICON_HELI = "ac-heli";
const ICON_SIZE = 64;

function drawIcon(draw: (ctx: CanvasRenderingContext2D) => void): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(ICON_SIZE / 2, ICON_SIZE / 2);
  ctx.fillStyle = "#ffffff";
  draw(ctx);
  return ctx.getImageData(0, 0, ICON_SIZE, ICON_SIZE);
}

/** Registers SDF aircraft icons so colour can be data-driven via `icon-color`. */
export function ensureIcons(map: MapLibreMap) {
  if (!map.hasImage(ICON_PLANE)) {
    const image = drawIcon((ctx) => {
      ctx.scale(3.6, 3.6);
      ctx.fill(new Path2D(AIRCRAFT_PATH));
    });
    map.addImage(ICON_PLANE, image, { sdf: true, pixelRatio: 2 });
  }
  if (!map.hasImage(ICON_HELI)) {
    const image = drawIcon((ctx) => {
      ctx.beginPath();
      ctx.ellipse(0, 2, 5, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-1.5, 8, 3, 14);
      ctx.fillRect(-6, 20, 12, 3);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-20, -14);
      ctx.lineTo(20, 18);
      ctx.moveTo(20, -14);
      ctx.lineTo(-20, 18);
      ctx.stroke();
    });
    map.addImage(ICON_HELI, image, { sdf: true, pixelRatio: 2 });
  }
}

const altitudeColorExpression: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["coalesce", ["get", "alt"], 0],
  ...ALTITUDE_COLOR_STOPS.flat(),
] as unknown as ExpressionSpecification;

export const aircraftColor: DataDrivenPropertyValueSpecification<string> = [
  "case",
  ["==", ["get", "em"], 1],
  "#ff4d57",
  ["==", ["get", "gnd"], 1],
  "#8a97ad",
  altitudeColorExpression,
];

export interface OverlayOptions {
  dark: boolean;
  cluster: boolean;
  showLabels: boolean;
  showAirports: boolean;
  showHeatmap: boolean;
}

/** Adds every AeroTrack source and layer to the current style (idempotent). */
export function installOverlays(map: MapLibreMap, options: OverlayOptions) {
  ensureIcons(map);
  const empty = { type: "FeatureCollection" as const, features: [] };
  const haloColor = options.dark ? "#060a12" : "#ffffff";
  const textColor = options.dark ? "#e7edf6" : "#0d1626";

  if (!map.getSource(SOURCES.heat)) map.addSource(SOURCES.heat, { type: "geojson", data: empty });
  if (!map.getSource(SOURCES.airports)) map.addSource(SOURCES.airports, { type: "geojson", data: empty });
  if (!map.getSource(SOURCES.trail)) map.addSource(SOURCES.trail, { type: "geojson", data: empty });
  if (!map.getSource(SOURCES.route)) map.addSource(SOURCES.route, { type: "geojson", data: empty });
  if (!map.getSource(SOURCES.selected)) map.addSource(SOURCES.selected, { type: "geojson", data: empty });
  if (!map.getSource(SOURCES.aircraft)) {
    map.addSource(SOURCES.aircraft, {
      type: "geojson",
      data: empty,
      cluster: options.cluster,
      clusterRadius: 30,
      clusterMaxZoom: 3,
      clusterMinPoints: 8,
    });
  }

  map.addLayer({
    id: LAYERS.heatmap,
    type: "heatmap",
    source: SOURCES.heat,
    layout: { visibility: options.showHeatmap ? "visible" : "none" },
    paint: {
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 6, 4, 14, 8, 24],
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 8, 1.6],
      "heatmap-opacity": 0.75,
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0,
        "rgba(0,0,0,0)",
        0.15,
        "#1d3d7a",
        0.35,
        "#2f6fe0",
        0.6,
        "#37c6e0",
        0.85,
        "#f0d25a",
        1,
        "#ff7a45",
      ],
    },
  });

  map.addLayer({
    id: LAYERS.airportDots,
    type: "circle",
    source: SOURCES.airports,
    minzoom: 4,
    layout: { visibility: options.showAirports ? "visible" : "none" },
    filter: ["any", ["==", ["get", "type"], "large"], [">=", ["zoom"], 6]],
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        3,
        ["match", ["get", "type"], "large", 2.5, 1.5],
        9,
        ["match", ["get", "type"], "large", 5, 3.5],
      ],
      "circle-color": options.dark ? "#0b111c" : "#ffffff",
      "circle-stroke-color": "#37c6e0",
      "circle-stroke-width": 1.2,
      "circle-stroke-opacity": 0.75,
    },
  });
  map.addLayer({
    id: LAYERS.airportLabels,
    type: "symbol",
    source: SOURCES.airports,
    minzoom: 5,
    layout: {
      visibility: options.showAirports ? "visible" : "none",
      "text-field": ["get", "code"],
      "text-font": LABEL_FONT_BOLD,
      "text-size": 11,
      "text-offset": [0, 1.1],
      "text-anchor": "top",
      "text-optional": true,
    },
    filter: ["any", ["==", ["get", "type"], "large"], [">=", ["zoom"], 7.5]],
    paint: { "text-color": "#37c6e0", "text-halo-color": haloColor, "text-halo-width": 1.4 },
  });

  map.addLayer({
    id: LAYERS.route,
    type: "line",
    source: SOURCES.route,
    layout: { "line-cap": "round" },
    paint: {
      "line-color": options.dark ? "#94a3ba" : "#4c5a70",
      "line-width": 1.4,
      "line-dasharray": [2, 3],
      "line-opacity": 0.8,
    },
  });
  map.addLayer({
    id: LAYERS.trail,
    type: "line",
    source: SOURCES.trail,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#37c6e0", "line-width": 2.4, "line-opacity": 0.9 },
  });

  map.addLayer({
    id: LAYERS.selectedHalo,
    type: "circle",
    source: SOURCES.selected,
    paint: {
      "circle-radius": 17,
      "circle-color": "rgba(61,139,253,0.18)",
      "circle-stroke-color": "#3d8bfd",
      "circle-stroke-width": 1.5,
    },
  });

  map.addLayer({
    id: LAYERS.clusters,
    type: "circle",
    source: SOURCES.aircraft,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": options.dark ? "rgba(61,139,253,0.22)" : "rgba(31,111,229,0.18)",
      "circle-stroke-color": "#3d8bfd",
      "circle-stroke-width": 1,
      "circle-radius": ["step", ["get", "point_count"], 12, 25, 16, 100, 21, 400, 27],
    },
  });
  map.addLayer({
    id: LAYERS.clusterCount,
    type: "symbol",
    source: SOURCES.aircraft,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": LABEL_FONT_BOLD,
      "text-size": 11,
      "text-allow-overlap": true,
    },
    paint: { "text-color": textColor },
  });

  map.addLayer({
    id: LAYERS.aircraft,
    type: "symbol",
    source: SOURCES.aircraft,
    filter: ["!", ["has", "point_count"]],
    layout: {
      "icon-image": ["case", ["==", ["get", "heli"], 1], ICON_HELI, ICON_PLANE],
      "icon-size": [
        "interpolate",
        ["linear"],
        ["zoom"],
        2,
        ["case", ["==", ["get", "gnd"], 1], 0.32, 0.42],
        8,
        ["case", ["==", ["get", "gnd"], 1], 0.5, 0.62],
        12,
        ["case", ["==", ["get", "gnd"], 1], 0.62, 0.78],
      ],
      "icon-rotate": ["coalesce", ["get", "trk"], 0],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["coalesce", ["get", "alt"], 0],
    },
    paint: {
      "icon-color": aircraftColor,
      "icon-halo-color": haloColor,
      "icon-halo-width": 1.2,
    },
  });

  map.addLayer({
    id: LAYERS.labels,
    type: "symbol",
    source: SOURCES.aircraft,
    minzoom: 6,
    filter: ["all", ["!", ["has", "point_count"]], ["has", "cs"]],
    layout: {
      visibility: options.showLabels ? "visible" : "none",
      "text-field": ["get", "cs"],
      "text-font": LABEL_FONT,
      "text-size": 10.5,
      "text-offset": [1.3, 0],
      "text-anchor": "left",
      "text-optional": true,
    },
    paint: { "text-color": textColor, "text-halo-color": haloColor, "text-halo-width": 1.3 },
  });
}

type AircraftProperties = {
  icao24: string;
  cs?: string;
  alt: number | null;
  trk: number;
  gnd: 0 | 1;
  em: 0 | 1;
  heli: 0 | 1;
};

/** Builds GeoJSON for aircraft, dead-reckoned to `now` (unix seconds). */
export function aircraftFeatures(
  aircraft: Aircraft[],
  now: number,
  bounds?: { west: number; south: number; east: number; north: number } | null,
): GeoJSON.FeatureCollection<GeoJSON.Point, AircraftProperties> {
  const features: GeoJSON.Feature<GeoJSON.Point, AircraftProperties>[] = [];
  for (const a of aircraft) {
    const [lat, lon] = extrapolate(a, now);
    if (bounds) {
      if (lat < bounds.south || lat > bounds.north) continue;
      if (
        bounds.west <= bounds.east
          ? lon < bounds.west || lon > bounds.east
          : lon < bounds.west && lon > bounds.east
      )
        continue;
    }
    const alt = altitudeOf(a);
    const props: AircraftProperties = {
      icao24: a.icao24,
      alt: alt === null ? null : Math.round(alt * M_TO_FT),
      trk: a.true_track ?? 0,
      gnd: a.on_ground ? 1 : 0,
      em: a.squawk && a.squawk in EMERGENCY_SQUAWKS ? 1 : 0,
      heli: a.category === 8 ? 1 : 0,
    };
    if (a.callsign) props.cs = a.callsign;
    features.push({
      type: "Feature",
      id: a.icao24,
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: props,
    });
  }
  return { type: "FeatureCollection", features };
}

export function setSourceData(map: MapLibreMap, id: string, data: GeoJSON.GeoJSON) {
  const source = map.getSource(id) as GeoJSONSource | undefined;
  source?.setData(data);
}

export function setLayerVisibility(map: MapLibreMap, ids: string[], visible: boolean) {
  for (const id of ids) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  }
}
