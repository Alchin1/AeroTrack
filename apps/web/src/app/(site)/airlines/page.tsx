import type { Metadata } from "next";
import { AirlineDirectory } from "@/components/airlines/airline-views";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Airlines",
  description:
    "Airline directory with ICAO and IATA codes and the number of each airline's aircraft tracked live.",
};

export default function AirlinesPage() {
  return (
    <>
      <PageHeader
        title="Airlines"
        description="Active airlines ranked by how many of their aircraft are tracked right now."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <AirlineDirectory />
      </div>
    </>
  );
}
