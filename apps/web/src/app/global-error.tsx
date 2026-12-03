"use client";

/** Last-resort boundary for errors in the root layout; renders its own document. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#060a12", color: "#e7edf6", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 420, margin: "20vh auto", textAlign: "center", padding: 16 }}>
          <h1 style={{ fontSize: 22, fontWeight: 600 }}>AeroTrack is temporarily unavailable</h1>
          <p style={{ color: "#94a3ba", fontSize: 14 }}>
            An unexpected error occurred while loading the application.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              background: "#3d8bfd",
              color: "white",
              border: 0,
              borderRadius: 6,
              padding: "8px 16px",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
