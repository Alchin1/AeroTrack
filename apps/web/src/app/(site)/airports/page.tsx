import type { Metadata } from "next";
import { Suspense } from "react";
import { AirportDirectory } from "@/components/airports/airport-directory";
import { PageHeader, Skeleton } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Airports",
  description:
    "Search more than 6,000 airports worldwide by name, city, IATA or ICAO code. View runways, weather and live nearby traffic.",
};

export default function AirportsPage() {
  return (
    <>
      <PageHeader
        title="Airports"
        description="Large and medium airports worldwide plus smaller airports with scheduled service. Reference data from OurAirports."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <AirportDirectory />
        </Suspense>
      </div>
    </>
  );
}
