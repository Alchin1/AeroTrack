import { ExternalLink, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  AirportFlightsSection,
  AirportTrafficSection,
  AirportWeatherCard,
} from "@/components/airports/airport-live";
import { RecordView } from "@/components/user/record-view";
import { Badge, buttonClasses, Panel, Skeleton } from "@/components/ui/primitives";
import { CollectionPicker, SaveButton, ShareButton } from "@/components/user/save-actions";
import { getAirport } from "@/lib/server-api";

export async function generateMetadata({ params }: PageProps<"/airports/[code]">): Promise<Metadata> {
  const { code } = await params;
  const airport = await getAirport(code);
  if (!airport) return { title: "Airport not found" };
  const place = [airport.municipality, airport.country].filter(Boolean).join(", ");
  return {
    title: `${airport.name} (${airport.code})`,
    description: `${airport.name} in ${place}: runways, current weather and live air traffic nearby.`,
  };
}

const SURFACE: Record<string, string> = {
  ASP: "Asphalt",
  ASPH: "Asphalt",
  CON: "Concrete",
  CONC: "Concrete",
  GRS: "Grass",
  GRVL: "Gravel",
  TURF: "Turf",
};

async function AirportContent({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const airport = await getAirport(code);
  if (!airport) notFound();

  const place = [airport.municipality, airport.region, airport.country].filter(Boolean).join(", ");
  return (
    <>
      <RecordView type="airport" itemRef={airport.code} label={airport.name} />
      <header className="border-b border-border bg-bg-elevated/40">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-3 text-[13px] text-subtle">
            <Link href="/airports" className="hover:text-fg">
              Airports
            </Link>{" "}
            / <span className="text-muted">{airport.code}</span>
          </nav>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-3xl font-semibold tracking-tight text-fg">
                  {airport.code}
                </span>
                {airport.icao && airport.icao !== airport.code && (
                  <span className="font-mono text-lg text-muted">{airport.icao}</span>
                )}
                <Badge tone={airport.type === "large" ? "accent" : "neutral"}>{airport.type} airport</Badge>
                {airport.scheduled_service && <Badge tone="cyan">Scheduled service</Badge>}
              </div>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
                {airport.name}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                <MapPin className="size-4" aria-hidden /> {place}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <SaveButton target={{ type: "airport", code: airport.code, name: airport.name }} />
              <CollectionPicker type="airport" itemRef={airport.code} label={airport.name} />
              <ShareButton path={`/airports/${airport.code}`} title={`${airport.name} on AeroTrack`} />
              <Link
                href={`/map?lat=${airport.lat}&lon=${airport.lon}&z=9`}
                className={buttonClasses("primary", "sm")}
              >
                View on live map
              </Link>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_340px] lg:px-8">
        <div className="min-w-0 space-y-10">
          <AirportTrafficSection
            code={airport.code}
            name={airport.name}
            lat={airport.lat}
            lon={airport.lon}
          />
          <AirportFlightsSection code={airport.code} />
        </div>
        <aside className="space-y-6">
          <AirportWeatherCard code={airport.code} />
          <Panel>
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">
              Airport information
            </h2>
            <dl className="divide-y divide-border px-4 text-[13px]">
              {[
                ["IATA", airport.iata],
                ["ICAO", airport.icao],
                [
                  "Elevation",
                  airport.elevation_ft !== null ? `${airport.elevation_ft.toLocaleString()} ft` : null,
                ],
                ["Coordinates", `${airport.lat.toFixed(4)}, ${airport.lon.toFixed(4)}`],
                ["Region", airport.region],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className={value ? "text-right font-mono text-fg" : "text-subtle italic"}>
                    {value ?? "Unavailable"}
                  </dd>
                </div>
              ))}
            </dl>
            {(airport.home_link || airport.wikipedia_link) && (
              <div className="flex flex-wrap gap-3 border-t border-border px-4 py-3 text-[13px]">
                {airport.home_link && (
                  <a
                    href={airport.home_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                  >
                    Website <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
                {airport.wikipedia_link && (
                  <a
                    href={airport.wikipedia_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                  >
                    Wikipedia <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
              </div>
            )}
          </Panel>
          <Panel>
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-fg">
              Runways ({airport.runways.length})
            </h2>
            {airport.runways.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-muted">No runway data available.</p>
            ) : (
              <ul className="divide-y divide-border text-[13px]">
                {airport.runways.map((runway) => (
                  <li key={runway.ident} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="font-mono font-medium text-fg">{runway.ident || "—"}</span>
                    <span className="text-right text-muted">
                      {runway.length_ft
                        ? `${runway.length_ft.toLocaleString()} × ${runway.width_ft ?? "?"} ft`
                        : "Size unknown"}
                      <span className="block text-xs text-subtle">
                        {SURFACE[(runway.surface ?? "").toUpperCase()] ?? runway.surface ?? "Surface unknown"}
                        {runway.lighted ? " · Lighted" : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <p className="text-[11px] text-subtle">Airport reference data: OurAirports (public domain).</p>
        </aside>
      </div>
    </>
  );
}

export default function AirportPage({ params }: PageProps<"/airports/[code]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl space-y-4 px-4 py-10 sm:px-6 lg:px-8">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-8 w-96" />
          <Skeleton className="h-[380px] w-full" />
        </div>
      }
    >
      <AirportContent params={params} />
    </Suspense>
  );
}
