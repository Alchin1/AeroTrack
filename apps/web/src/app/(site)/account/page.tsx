import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountSettings } from "@/components/account/account-settings";
import { PageHeader, Skeleton } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Account settings",
  description: "Manage your AeroTrack profile, display units, theme and password.",
  robots: { index: false },
};

export default function AccountPage() {
  return (
    <>
      <PageHeader title="Account settings" description="Profile, display preferences and security." />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <AccountSettings />
        </Suspense>
      </div>
    </>
  );
}
