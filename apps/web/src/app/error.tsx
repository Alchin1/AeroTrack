"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonClasses } from "@/components/ui/primitives";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-24">
      <div role="alert" className="max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted">
          An unexpected error interrupted this page. You can try again, or head back to the live map.
        </p>
        {error.digest && <p className="mt-2 font-mono text-xs text-subtle">Reference: {error.digest}</p>}
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={reset}>Try again</Button>
          <Link href="/map" className={buttonClasses("secondary")}>
            Live map
          </Link>
        </div>
      </div>
    </main>
  );
}
