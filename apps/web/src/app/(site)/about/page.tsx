import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "About",
  description:
    "What AeroTrack is, the data sources it uses, its technical limitations and how it handles your privacy.",
};

const SOURCES = [
  {
    name: "The OpenSky Network",
    href: "https://opensky-network.org",
    use: "Live aircraft state vectors (position, altitude, velocity, heading, squawk) and, when credentials are configured, recorded airport arrivals and departures.",
    terms:
      "Non-commercial use with attribution. Matthias Schäfer, Martin Strohmeier, Vincent Lenders, Ivan Martinovic and Matthias Wilhelm. “Bringing Up OpenSky: A Large-scale ADS-B Sensor Network for Research”. IPSN 2014.",
  },
  {
    name: "adsb.lol",
    href: "https://adsb.lol",
    use: "Regional live aircraft positions for the area being viewed, used when the worldwide OpenSky feed is not reachable from AeroTrack's hosting.",
    terms: "Open Database License (ODbL) 1.0. Data © adsb.lol contributors.",
  },
  {
    name: "AirLabs (not shown publicly)",
    href: "https://airlabs.co",
    use: "Scheduled departures and arrivals with flight status. Connected and verified, but not displayed publicly.",
    terms:
      "AirLabs describes its free plan as a trial and grants free access to non-commercial projects on request, so schedules stay hidden until that permission is granted.",
  },
  {
    name: "adsbdb",
    href: "https://www.adsbdb.com",
    use: "Aircraft registry details (registration, type, owner) by Mode S address.",
    terms: "Free public API; aircraft data credited by adsbdb to PlaneBase. adsbdb's route data is not used.",
  },
  {
    name: "Virtual Radar Server standing data",
    href: "https://github.com/vradarserver/standing-data",
    use: "Filed routes for airline callsigns, used for aircraft routes and live arrivals and departures at airports.",
    terms:
      "CC0 1.0 (public domain dedication); routes contributed by Virtual Radar Server users. Filed routes can differ from the flight operated.",
  },
  {
    name: "Planespotters.net",
    href: "https://www.planespotters.net",
    use: "Aircraft photographs, always shown with the photographer's name and a link to the original photo.",
    terms: "Photos remain the property of their photographers.",
  },
  {
    name: "NOAA Aviation Weather Center",
    href: "https://aviationweather.gov",
    use: "METAR observations and TAF forecasts for airports.",
    terms: "US Government public data.",
  },
  {
    name: "OurAirports",
    href: "https://ourairports.com/data/",
    use: "Airports, runways, countries and regions.",
    terms: "Public domain.",
  },
  {
    name: "OpenFlights",
    href: "https://openflights.org/data",
    use: "Airline names and ICAO/IATA designators.",
    terms: "Open Database License (ODbL) 1.0.",
  },
  {
    name: "OpenStreetMap, CARTO and EOX",
    href: "https://www.openstreetmap.org/copyright",
    use: "Basemaps: © OpenStreetMap contributors, © CARTO; satellite imagery Sentinel-2 cloudless 2020 by EOX IT Services GmbH (contains modified Copernicus Sentinel data).",
    terms:
      "OpenStreetMap data under ODbL; CARTO basemaps under their free-use terms; Sentinel-2 cloudless 2020 under CC BY-NC-SA 4.0.",
  },
];

const LIMITATIONS = [
  "Coverage depends on volunteer ADS-B receivers. Oceans, polar routes and parts of Africa, Asia and South America have gaps, and some aircraft do not broadcast ADS-B at all.",
  "The OpenSky Network blocks requests from cloud-hosting networks. Where AeroTrack is hosted in the cloud and cannot reach it, the worldwide view is unavailable and live aircraft are loaded region by region from adsb.lol when you zoom in. adsb.lol's free quota limits how often regions refresh (about once a minute), so busy periods may show cached data, which is labelled.",
  "Volunteer ADS-B receivers are dense in North America, Europe, East Asia and Australia but sparse in parts of Central Asia, Iran, Africa and South America. Airport pages show regional traffic next to nearby traffic and label coverage as good, limited or none, so missing coverage is never presented as empty airspace.",
  "Without OpenSky API credentials the server refreshes global data about every 15 minutes to stay within the anonymous daily credit limit; with credentials it refreshes about every 90 seconds. Between updates, map positions are estimated from the last reported speed and heading for up to three minutes, and the data age is always displayed.",
  "Routes come from a callsign database and are labelled as scheduled; they can be wrong for charter, positioning or re-used callsigns. Aircraft type and registration are only shown when the registry lookup returns them.",
  "Airline filters and counts rely on airline-style callsigns (three-letter ICAO designator followed by a number). Aircraft operating under registration callsigns are not attributed to an airline.",
  "Approach and departure activity at airports is inferred from altitude, vertical rate and heading — it is not taken from flight plans.",
  "Historical trends and playback only cover snapshots collected by this AeroTrack server; positions are kept for a limited retention window.",
  "AeroTrack is not a source for navigation, safety or operational decisions.",
];

export default function AboutPage() {
  return (
    <>
      <PageHeader
        title="About AeroTrack"
        description="A real-time aviation platform for enthusiasts, travellers and anyone curious about what is flying overhead."
      />
      <div className="mx-auto max-w-3xl space-y-12 px-4 py-10 text-[15px] leading-relaxed text-muted sm:px-6">
        <section aria-labelledby="what">
          <h2 id="what" className="mb-3 text-lg font-semibold text-fg">
            What it is
          </h2>
          <p>
            AeroTrack collects live aircraft positions broadcast over ADS-B and received by a worldwide
            network of ground stations, enriches them with registry, route, photo and weather data, and
            presents them on an interactive map alongside airport and airline information and traffic
            analytics.
          </p>
          <p className="mt-3">
            Its purpose is to make global air traffic understandable at a glance — while being precise about
            where each number comes from and honest about what is unknown. Fields without data are marked as
            unavailable rather than guessed.
          </p>
        </section>

        <section aria-labelledby="features">
          <h2 id="features" className="mb-3 text-lg font-semibold text-fg">
            Main features
          </h2>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <Link href="/map" className="text-accent hover:underline">
                Live map
              </Link>{" "}
              with search, altitude colouring, filters, trails, scheduled routes, heatmap, 2D/3D projections,
              follow mode and historical playback.
            </li>
            <li>Aircraft pages with registry details, photos, route and recorded positions.</li>
            <li>
              <Link href="/airports" className="text-accent hover:underline">
                Airports
              </Link>{" "}
              with runways, METAR/TAF and live nearby traffic;{" "}
              <Link href="/airlines" className="text-accent hover:underline">
                airlines
              </Link>{" "}
              with live fleets.
            </li>
            <li>
              <Link href="/analytics" className="text-accent hover:underline">
                Analytics
              </Link>{" "}
              computed from real snapshots, with sources and timestamps.
            </li>
            <li>
              Accounts with saved aircraft, airport bookmarks, collections, synced preferences and flight
              alerts.
            </li>
          </ul>
        </section>

        <section aria-labelledby="data-sources-heading" id="data-sources" className="scroll-mt-20">
          <h2 id="data-sources-heading" className="mb-3 text-lg font-semibold text-fg">
            Data sources and attribution
          </h2>
          <dl className="divide-y divide-border rounded-lg border border-border bg-surface">
            {SOURCES.map((source) => (
              <div key={source.name} className="px-4 py-3">
                <dt>
                  <a
                    href={source.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-fg hover:text-accent"
                  >
                    {source.name}
                  </a>
                </dt>
                <dd className="mt-1 text-[13px]">{source.use}</dd>
                <dd className="mt-1 text-xs text-subtle">{source.terms}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="limitations">
          <h2 id="limitations" className="mb-3 text-lg font-semibold text-fg">
            Technical limitations
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            {LIMITATIONS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="privacy-heading" id="privacy" className="scroll-mt-20">
          <h2 id="privacy-heading" className="mb-3 text-lg font-semibold text-fg">
            Privacy
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Aircraft data shown is broadcast publicly by aircraft transponders and published by the sources
              above. AeroTrack does not attempt to identify private individuals on board.
            </li>
            <li>
              Without an account, preferences and recently viewed items stay in your browser&apos;s local
              storage. No advertising or third-party tracking scripts are used.
            </li>
            <li>
              With an account, your email address, profile, preferences and saved items are stored in Supabase
              and protected by row-level security so only you can access them. You can remove saved items and
              history at any time.
            </li>
            <li>
              Contact form messages are stored only to reply to you and cannot be read through the public API.
            </li>
            <li>
              The &ldquo;locate me&rdquo; map control uses your browser&apos;s location only on your device to
              center the map; it is never sent to AeroTrack&apos;s servers.
            </li>
          </ul>
        </section>

        <section aria-labelledby="creator">
          <h2 id="creator" className="mb-3 text-lg font-semibold text-fg">
            Creator
          </h2>
          <p>
            AeroTrack is created by Alchin Daryabarijavad. The source code is available on{" "}
            <a
              href="https://github.com/Alchin1/AeroTrack"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              GitHub
            </a>
            . Questions and feedback are welcome via the{" "}
            <Link href="/contact" className="text-accent hover:underline">
              contact page
            </Link>
            .
          </p>
        </section>
      </div>
    </>
  );
}
