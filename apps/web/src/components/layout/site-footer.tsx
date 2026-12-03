import Link from "next/link";
import { Logo } from "@/components/brand/logo";

const COLUMNS = [
  {
    title: "Explore",
    links: [
      { href: "/map", label: "Live Map" },
      { href: "/airports", label: "Airports" },
      { href: "/airlines", label: "Airlines" },
      { href: "/analytics", label: "Analytics" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/my-flights", label: "My Flights" },
      { href: "/account", label: "Settings" },
      { href: "/login", label: "Sign in" },
    ],
  },
  {
    title: "AeroTrack",
    links: [
      { href: "/about", label: "About" },
      { href: "/about#data-sources", label: "Data sources" },
      { href: "/about#privacy", label: "Privacy" },
      { href: "/contact", label: "Contact" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-bg-elevated/50">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)] lg:px-8">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-3 text-sm text-muted">The world in flight.</p>
          <p className="mt-4 text-xs leading-relaxed text-subtle">
            Aircraft positions from{" "}
            <a
              className="underline hover:text-muted"
              href="https://opensky-network.org"
              rel="noopener noreferrer"
              target="_blank"
            >
              The OpenSky Network
            </a>{" "}
            and{" "}
            <a
              className="underline hover:text-muted"
              href="https://adsb.lol"
              rel="noopener noreferrer"
              target="_blank"
            >
              adsb.lol
            </a>{" "}
            (ODbL). Airport data from OurAirports. Not for navigation or operational use.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <p className="text-xs font-semibold tracking-wider text-subtle uppercase">{column.title}</p>
            <ul className="mt-3 space-y-2">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-muted transition-colors hover:text-fg">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-subtle sm:px-6 lg:px-8">
          © 2026 AeroTrack. Created by Alchin Daryabarijavad.
        </p>
      </div>
    </footer>
  );
}
