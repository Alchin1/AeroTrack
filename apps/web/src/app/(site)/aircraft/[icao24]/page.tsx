import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AircraftPageView } from "@/components/aircraft/aircraft-page-view";
import { Skeleton } from "@/components/ui/primitives";

export async function generateMetadata({ params }: PageProps<"/aircraft/[icao24]">): Promise<Metadata> {
  const { icao24 } = await params;
  return {
    title: `Aircraft ${icao24.toUpperCase()}`,
    description: `Live position, registry details, route and recorded track for aircraft ${icao24.toUpperCase()}.`,
  };
}

async function AircraftContent({ params }: { params: Promise<{ icao24: string }> }) {
  const { icao24 } = await params;
  if (!/^[0-9a-f]{6}$/i.test(icao24)) notFound();
  return <AircraftPageView icao24={icao24.toLowerCase()} />;
}

export default function AircraftPage({ params }: PageProps<"/aircraft/[icao24]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl space-y-4 px-4 py-10 sm:px-6 lg:px-8">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-72 w-full" />
        </div>
      }
    >
      <AircraftContent params={params} />
    </Suspense>
  );
}
