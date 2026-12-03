import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { buttonClasses } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-24">
      <div className="max-w-md text-center">
        <LogoMark className="mx-auto mb-6 size-12" />
        <p className="font-mono text-sm text-cyan">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg">This page has left the radar</h1>
        <p className="mt-2 text-sm text-muted">
          The page you are looking for does not exist, or the aircraft or airport could not be found.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/" className={buttonClasses("primary")}>
            Go home
          </Link>
          <Link href="/map" className={buttonClasses("secondary")}>
            Open live map
          </Link>
        </div>
      </div>
    </main>
  );
}
