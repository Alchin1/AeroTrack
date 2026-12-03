"use client";

import { clsx } from "clsx";
import { LogOut, Menu, Monitor, Moon, Settings, Sun, User, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { useAuth } from "@/components/providers/auth-provider";
import { buttonClasses } from "@/components/ui/primitives";
import { setPreferences, usePreferences, type ThemePreference } from "@/lib/preferences";

export const NAV_ITEMS = [
  { href: "/map", label: "Live Map" },
  { href: "/airports", label: "Airports" },
  { href: "/airlines", label: "Airlines" },
  { href: "/analytics", label: "Analytics" },
  { href: "/my-flights", label: "My Flights" },
  { href: "/about", label: "About" },
] as const;

const THEME_ORDER: ThemePreference[] = ["dark", "light", "system"];
const THEME_ICON = { dark: Moon, light: Sun, system: Monitor };

export function ThemeToggle() {
  const { theme } = usePreferences();
  const Icon = THEME_ICON[theme];
  const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length];
  return (
    <button
      type="button"
      onClick={() => setPreferences({ theme: next })}
      className={buttonClasses("ghost", "icon")}
      aria-label={`Theme: ${theme}. Switch to ${next}.`}
      title={`Theme: ${theme}`}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function AccountMenu() {
  const { configured, user, loading, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!configured || loading) return null;
  if (!user) {
    return (
      <Link href="/login" className={buttonClasses("secondary", "sm")}>
        Sign in
      </Link>
    );
  }
  const initial = (user.user_metadata?.display_name || user.email || "?").slice(0, 1).toUpperCase();
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex size-8 items-center justify-center rounded-full border border-border bg-surface-2 text-[13px] font-semibold text-fg hover:border-border-strong"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
      >
        {initial}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-56 animate-fade-in rounded-lg border border-border bg-surface p-1 shadow-panel"
        >
          <p className="truncate px-3 py-2 text-xs text-muted">{user.email}</p>
          <Link
            role="menuitem"
            href="/account"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded px-3 py-2 text-sm hover:bg-surface-hover"
          >
            <Settings className="size-4 text-muted" aria-hidden /> Account settings
          </Link>
          <Link
            role="menuitem"
            href="/my-flights"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded px-3 py-2 text-sm hover:bg-surface-hover"
          >
            <User className="size-4 text-muted" aria-hidden /> My Flights
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={async () => {
              setOpen(false);
              await signOut();
              router.push("/");
            }}
            className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-surface-hover"
          >
            <LogOut className="size-4 text-muted" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The pathname is request-time data, so the header renders inside a Suspense
 * boundary; the fallback is the same header without active-link state.
 */
export function SiteHeader() {
  return (
    <Suspense fallback={<HeaderView pathname={null} />}>
      <PathAwareHeader />
    </Suspense>
  );
}

function PathAwareHeader() {
  return <HeaderView pathname={usePathname()} />;
}

function HeaderView({ pathname }: { pathname: string | null }) {
  // The menu belongs to the page it was opened on, so navigating closes it.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const mobileOpen = menuPath === pathname;
  const isMap = pathname === "/map";

  return (
    <header
      className={clsx(
        "z-40 border-b border-border bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70",
        isMap ? "relative" : "sticky top-0",
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-6 px-4 sm:px-6">
        <Link href="/" aria-label="AeroTrack home" className="shrink-0">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active =
                pathname !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`));
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "rounded-md px-3 py-1.5 text-[13.5px] font-medium transition-colors",
                      active ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <ThemeToggle />
          <AccountMenu />
          <button
            type="button"
            className={clsx(buttonClasses("ghost", "icon"), "lg:hidden")}
            onClick={() => setMenuPath(mobileOpen ? null : pathname)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
          >
            {mobileOpen ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </div>
      {mobileOpen && (
        <nav id="mobile-nav" aria-label="Mobile" className="animate-fade-in border-t border-border lg:hidden">
          <ul className="mx-auto grid max-w-7xl gap-1 px-4 py-3">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                  className="block rounded-md px-3 py-2.5 text-[15px] font-medium text-fg hover:bg-surface-hover"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/contact"
                className="block rounded-md px-3 py-2.5 text-[15px] font-medium text-fg hover:bg-surface-hover"
              >
                Contact
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
