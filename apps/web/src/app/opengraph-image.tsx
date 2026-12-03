import { ImageResponse } from "next/og";
import { AIRCRAFT_PATH } from "@/components/brand/logo";

export const alt = "AeroTrack — The world in flight";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 80,
        background: "radial-gradient(ellipse at 75% 40%, #12305e 0%, #060a12 60%)",
        color: "#e7edf6",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <svg viewBox="0 0 32 32" width="88" height="88">
          <path
            d="M24.9 8.2A12 12 0 1 0 27.6 18.6"
            fill="none"
            stroke="#3d8bfd"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path d={AIRCRAFT_PATH} transform="translate(24.3 9.4) rotate(45) scale(1.05)" fill="#e7edf6" />
        </svg>
        <span style={{ fontSize: 56, fontWeight: 600 }}>AeroTrack</span>
      </div>
      <div style={{ fontSize: 84, fontWeight: 700, marginTop: 40, letterSpacing: -2 }}>
        The world in flight.
      </div>
      <div style={{ fontSize: 32, color: "#94a3ba", marginTop: 20 }}>
        Live global air traffic, airports, airlines and analytics.
      </div>
    </div>,
    size,
  );
}
