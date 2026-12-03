import { ImageResponse } from "next/og";
import { AIRCRAFT_PATH } from "@/components/brand/logo";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#0b111c" }}>
      <svg viewBox="0 0 32 32" width="180" height="180">
        <path
          d="M24.9 8.2A12 12 0 1 0 27.6 18.6"
          fill="none"
          stroke="#3d8bfd"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M9.2 22.4c3.6-1.2 8.7-4.9 12.4-9.4"
          fill="none"
          stroke="#37c6e0"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="0.1 3.2"
        />
        <path d={AIRCRAFT_PATH} transform="translate(24.3 9.4) rotate(45) scale(1.05)" fill="#e7edf6" />
      </svg>
    </div>,
    size,
  );
}
