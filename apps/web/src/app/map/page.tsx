import type { Metadata } from "next";
import { MapLoader } from "./map-loader";

export const metadata: Metadata = {
  title: "Live Flight Map",
  description:
    "Interactive live map of aircraft worldwide with search, filters, flight trails, 3D globe view and historical playback.",
};

export default function MapPage() {
  return (
    <main className="flex-1">
      <h1 className="sr-only">Live flight map</h1>
      <MapLoader />
    </main>
  );
}
