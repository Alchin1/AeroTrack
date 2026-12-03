import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/layout/site-header";
import { AuthProvider } from "@/components/providers/auth-provider";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "AeroTrack — The world in flight",
    template: "%s · AeroTrack",
  },
  description:
    "Track aircraft worldwide on an interactive live map, explore airports and airlines, and analyse global air traffic from real ADS-B data.",
  applicationName: "AeroTrack",
  keywords: ["flight tracker", "live air traffic", "ADS-B", "aircraft map", "airports", "aviation analytics"],
  authors: [{ name: "Alchin Daryabarijavad" }],
  creator: "Alchin Daryabarijavad",
  openGraph: {
    type: "website",
    siteName: "AeroTrack",
    title: "AeroTrack — The world in flight",
    description: "Live global air traffic, airports, airlines and aviation analytics.",
  },
  twitter: { card: "summary_large_image", title: "AeroTrack — The world in flight" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#060a12" },
    { media: "(prefers-color-scheme: light)", color: "#f5f7fb" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col antialiased">
        <AuthProvider>
          <SiteHeader />
          <div id="main" className="flex flex-1 flex-col">
            {children}
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
