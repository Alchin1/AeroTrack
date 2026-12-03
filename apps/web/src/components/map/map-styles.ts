import type { StyleSpecification } from "maplibre-gl";
import type { MapStyleId } from "@/lib/preferences";

export const GLYPHS_URL = "https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf";
export const LABEL_FONT = ["Montserrat Medium", "Open Sans Regular"];
export const LABEL_FONT_BOLD = ["Montserrat SemiBold", "Open Sans Bold"];

const satelliteStyle: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS_URL,
  sources: {
    s2cloudless: {
      type: "raster",
      tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"],
      tileSize: 256,
      maxzoom: 15,
      attribution:
        '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2020</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)',
    },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#0a0f18" } },
    { id: "s2cloudless", type: "raster", source: "s2cloudless" },
  ],
};

export interface MapStyleOption {
  id: MapStyleId;
  label: string;
  style: string | StyleSpecification;
  /** Whether overlays should use light-on-dark colours. */
  dark: boolean;
}

export const MAP_STYLES: Record<MapStyleId, MapStyleOption> = {
  dark: {
    id: "dark",
    label: "Dark",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    dark: true,
  },
  light: {
    id: "light",
    label: "Light",
    style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
    dark: false,
  },
  streets: {
    id: "streets",
    label: "Streets",
    style: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
    dark: false,
  },
  satellite: { id: "satellite", label: "Satellite", style: satelliteStyle, dark: true },
};
