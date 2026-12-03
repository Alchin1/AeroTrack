import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AirlineFleet } from "@/components/airlines/airline-views";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { getAirline } from "@/lib/server-api";

export async function generateMetadata({ params }: PageProps<"/airlines/[icao]">): Promise<Metadata> {
  const { icao } = await params;
  const airline = await getAirline(icao);
  if (!airline) return { title: "Airline not found" };
  return {
    title: `${airline.name} (${airline.icao})`,
    description: `Live aircraft currently tracked for ${airline.name}, with altitude, speed and position.`,
  };
}

async function AirlineContent({ params }: { params: Promise<{ icao: string }> }) {
  const { icao } = await params;
  const airline = await getAirline(icao);
  if (!airline) notFound();
  return (
    <>
      <header className="border-b border-border bg-bg-elevated/40">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-3 text-[13px] text-subtle">
            <Link href="/airlines" className="hover:text-fg">
              Airlines
            </Link>{" "}
            / <span className="text-muted">{airline.icao}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-2xl font-semibold text-fg">{airline.icao}</span>
            {airline.iata && <span className="font-mono text-lg text-muted">{airline.iata}</span>}
            {!airline.active && <Badge tone="warning">Listed as inactive</Badge>}
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{airline.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {[airline.callsign && `Radio callsign “${airline.callsign}”`, airline.country]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <AirlineFleet icao={airline.icao} />
      </div>
    </>
  );
}

export default function AirlinePage({ params }: PageProps<"/airlines/[icao]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl space-y-4 px-4 py-10 sm:px-6 lg:px-8">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      <AirlineContent params={params} />
    </Suspense>
  );
}
