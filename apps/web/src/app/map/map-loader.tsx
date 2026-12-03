"use client";

import dynamic from "next/dynamic";

/** MapLibre requires browser APIs (WebGL, workers), so the explorer renders client-side only. */
const MapExplorer = dynamic(() => import("@/components/map/map-explorer"), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-[calc(100dvh-3.5rem)] items-center justify-center bg-[var(--map-bg)]"
      aria-busy="true"
    >
      <p className="text-sm text-muted">Loading live map…</p>
    </div>
  ),
});

export function MapLoader() {
  return <MapExplorer />;
}
