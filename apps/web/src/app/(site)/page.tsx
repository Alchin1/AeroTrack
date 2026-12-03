import {
  ArrowRight,
  BarChart3,
  Bookmark,
  Globe2,
  History,
  PlaneLanding,
  Radar,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { Highlights, LiveStats, MapPreview } from "@/components/home/home-widgets";
import { GlobalSearch } from "@/components/search/global-search";
import { ButtonLink, SectionHeading } from "@/components/ui/primitives";

const FEATURES = [
  {
    icon: Radar,
    title: "Live flight map",
    body: "Thousands of aircraft on a fast WebGL map, coloured by altitude, with trails, routes and smooth movement between updates.",
    href: "/map",
  },
  {
    icon: Globe2,
    title: "2D map and 3D globe",
    body: "Switch projections, basemaps and layers — including a traffic density heatmap — without losing your place.",
    href: "/map",
  },
  {
    icon: SlidersHorizontal,
    title: "Precise filters",
    body: "Narrow traffic by altitude, ground speed, airline, country of registration, category or squawk code.",
    href: "/map",
  },
  {
    icon: PlaneLanding,
    title: "Airport intelligence",
    body: "Over 6,000 airports with runways, current METAR and TAF, and live traffic around each field.",
    href: "/airports",
  },
  {
    icon: BarChart3,
    title: "Traffic analytics",
    body: "Distributions and trends calculated from collected snapshots, with every source and timestamp shown.",
    href: "/analytics",
  },
  {
    icon: History,
    title: "Historical playback",
    body: "Step back through recently recorded traffic to see how the skies changed.",
    href: "/map",
  },
  {
    icon: Bookmark,
    title: "Personal collections",
    body: "Save aircraft and airports, organise them into collections and pick up on any device.",
    href: "/my-flights",
  },
];

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_70%_40%,var(--accent-soft),transparent_60%)]"
        />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pt-12 pb-14 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:gap-14 lg:px-8 lg:pt-16 lg:pb-20">
          <div>
            <p className="mb-4 text-xs font-medium tracking-[0.16em] text-cyan uppercase">
              Real-time aviation platform
            </p>
            <h1 className="text-4xl leading-[1.05] font-semibold tracking-[-0.03em] text-fg sm:text-5xl lg:text-6xl">
              The world in flight.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Follow live aircraft across the globe, explore airports and airlines, and understand air traffic
              through analytics built from real ADS-B data.
            </p>
            <div className="mt-8 max-w-xl">
              <GlobalSearch />
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href="/map" size="lg">
                Open live map <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
              <ButtonLink href="/airports" variant="secondary" size="lg">
                Explore airports
              </ButtonLink>
            </div>
          </div>
          <div className="relative">
            <div className="aspect-square w-full overflow-hidden rounded-xl border border-border bg-[var(--map-bg)] shadow-panel sm:aspect-[4/3.4]">
              <MapPreview />
            </div>
            <Link
              href="/map"
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/95 px-3 py-1.5 text-xs font-medium text-fg shadow-panel backdrop-blur hover:border-border-strong"
            >
              Full map <ArrowRight className="size-3" aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      <LiveStats />

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Right now"
          title="Featured aircraft and airports"
          description="Ranked from the latest live data. Select any aircraft to see it on the live map."
          action={
            <ButtonLink href="/analytics" variant="secondary" size="sm">
              All analytics <ArrowRight className="size-3.5" aria-hidden />
            </ButtonLink>
          }
        />
        <div className="mt-8">
          <Highlights />
        </div>
      </section>

      <section className="border-t border-border bg-bg-elevated/40">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <SectionHeading
            eyebrow="Platform"
            title="Built for people who look up"
            description="Everything in AeroTrack runs on real, attributed data sources. When something is unavailable, it says so."
          />
          <ul className="mt-10 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="bg-surface">
                <Link
                  href={feature.href}
                  className="group block h-full p-5 transition-colors hover:bg-surface-hover"
                >
                  <feature.icon className="size-5 text-cyan" aria-hidden />
                  <h3 className="mt-4 text-[15px] font-semibold text-fg">{feature.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{feature.body}</p>
                </Link>
              </li>
            ))}
            <li className="flex flex-col justify-between bg-surface p-5">
              <p className="text-[13px] leading-relaxed text-muted">
                Positions come from volunteer ADS-B receiver networks — the OpenSky Network and adsb.lol — so
                coverage varies by region.
              </p>
              <Link
                href="/about#data-sources"
                className="mt-4 text-[13px] font-medium text-accent hover:underline"
              >
                About the data →
              </Link>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
