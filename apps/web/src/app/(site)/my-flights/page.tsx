import type { Metadata } from "next";
import { MyFlights } from "@/components/my-flights/my-flights";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "My Flights",
  description: "Your saved aircraft, bookmarked airports, collections and recently viewed items.",
  robots: { index: false },
};

export default function MyFlightsPage() {
  return (
    <>
      <PageHeader
        title="My Flights"
        description="Saved aircraft with live status, bookmarked airports, personal collections and recent history."
      />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <MyFlights />
      </div>
    </>
  );
}
