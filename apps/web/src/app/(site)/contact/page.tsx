import { MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { ContactForm } from "./contact-form";

export const metadata: Metadata = {
  title: "Contact",
  description: "Send feedback, report a data issue or ask a question about AeroTrack.",
};

export default function ContactPage() {
  return (
    <>
      <PageHeader title="Contact" description="Feedback, data issues and questions are all welcome." />
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_280px] lg:px-8">
        <Panel className="p-6">
          <ContactForm />
        </Panel>
        <aside className="space-y-4 text-[13px] text-muted">
          <div>
            <h2 className="text-sm font-semibold text-fg">Reporting a data issue?</h2>
            <p className="mt-1">
              Include the aircraft&apos;s ICAO address or callsign and the time you saw it. AeroTrack shows
              data as received from its providers and cannot correct upstream records.
            </p>
          </div>
          <a
            href="https://github.com/Alchin1/AeroTrack/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-accent hover:underline"
          >
            <MessageSquare className="size-4" aria-hidden /> Open an issue on GitHub
          </a>
          <p className="text-xs text-subtle">
            Messages are stored only to answer you. See the{" "}
            <a href="/about#privacy" className="underline">
              privacy notes
            </a>
            .
          </p>
        </aside>
      </div>
    </>
  );
}
