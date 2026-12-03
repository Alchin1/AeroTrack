import type { Metadata } from "next";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Analytics",
  description:
    "Global air traffic analytics computed from live ADS-B data: altitude and speed distributions, regions, airlines and trends.",
};

export default function AnalyticsPage() {
  return (
    <>
      <PageHeader
        title="Analytics"
        description="Statistics calculated from live aircraft data collected by this server. Every view states its source, coverage and time."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <AnalyticsDashboard />
      </div>
    </>
  );
}
