import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AeroTrack — The world in flight",
    short_name: "AeroTrack",
    description: "Live global air traffic, airports, airlines and aviation analytics.",
    start_url: "/map",
    display: "standalone",
    background_color: "#060a12",
    theme_color: "#060a12",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
