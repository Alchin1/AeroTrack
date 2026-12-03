import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Request a password reset link for your AeroTrack account.",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
