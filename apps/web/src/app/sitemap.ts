import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

/** Busy hub airports are listed explicitly; every airport page is also reachable from the directory. */
const FEATURED_AIRPORTS = [
  "ATL",
  "DXB",
  "DFW",
  "LHR",
  "HND",
  "DEN",
  "IST",
  "LAX",
  "ORD",
  "CDG",
  "DEL",
  "AMS",
  "FRA",
  "SIN",
  "JFK",
  "ICN",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/map", "/airports", "/airlines", "/analytics", "/about", "/contact"].map((path) => ({
    url: `${siteUrl}${path}`,
    changeFrequency: path === "/map" || path === "/analytics" ? ("always" as const) : ("weekly" as const),
    priority: path === "" ? 1 : 0.8,
  }));
  const airports = FEATURED_AIRPORTS.map((code) => ({
    url: `${siteUrl}/airports/${code}`,
    changeFrequency: "daily" as const,
    priority: 0.6,
  }));
  return [...pages, ...airports];
}
