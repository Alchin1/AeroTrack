import type { NextConfig } from "next";

/**
 * Origin of the AeroTrack FastAPI service. Browser requests to `/api/v1/*` are
 * proxied there so the frontend and API share an origin (no CORS, no exposed
 * backend URL configuration in client bundles).
 */
const apiOrigin = (process.env.AEROTRACK_API_ORIGIN ?? "http://localhost:8000").replace(/\/$/, "");

/**
 * Content Security Policy listing exactly the third-party origins AeroTrack uses:
 * basemap tiles, glyphs and sprites (CARTO, EOX), aircraft photos (Planespotters,
 * airport-data.com) and Supabase. Inline scripts/styles remain allowed for the
 * theme bootstrap and framework-injected styles. Production only, so development
 * tooling (which needs eval) keeps working.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.cartocdn.com https://tiles.maps.eox.at https://*.plnspttrs.net https://*.airport-data.com https://airport-data.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.cartocdn.com https://tiles.maps.eox.at https://*.supabase.co wss://*.supabase.co",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Content-Security-Policy", value: contentSecurityPolicy }]
    : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiOrigin}/api/v1/:path*` }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
