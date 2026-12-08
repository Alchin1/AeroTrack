import type { Metadata } from "next";
import { Suspense } from "react";
import { ConfirmEmailForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = {
  title: "Confirm your email",
  description: "Activate your AeroTrack account.",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <ConfirmEmailForm />
    </Suspense>
  );
}
