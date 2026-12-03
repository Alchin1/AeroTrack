"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button, Input, Select, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import type { AirportSummary } from "@/lib/types";
import { formatNumber } from "@/lib/units";

const PAGE_SIZE = 40;

export function AirportDirectory() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const country = params.get("country") ?? "";
  const type = params.get("type") ?? "";
  const scheduled = params.get("scheduled") === "1";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [draft, setDraft] = useState(q);

  const setParams = (update: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(update)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in update)) next.delete("page");
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  // Debounce free-text search into the URL.
  useEffect(() => {
    if (draft === q) return;
    const id = setTimeout(() => setParams({ q: draft.trim() || null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const countries = useApi<{ items: { code: string; name: string; airports: number }[] }>(
    "/api/v1/airports/countries",
  );
  const { data, error, loading, reload } = useApi<{ total: number; items: AirportSummary[] }>(
    "/api/v1/airports",
    {
      q: q || undefined,
      country: country || undefined,
      type: type || undefined,
      scheduled: scheduled ? "true" : undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    },
  );
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-[1fr_220px_160px_auto]">
        <label className="relative block">
          <span className="sr-only">Search airports</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
            aria-hidden
          />
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Name, city, IATA or ICAO code"
            className="h-10 pl-9"
          />
        </label>
        <Select
          aria-label="Country"
          value={country}
          onChange={(e) => setParams({ country: e.target.value || null })}
          className="h-10"
        >
          <option value="">All countries</option>
          {countries.data?.items.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} ({c.airports})
            </option>
          ))}
        </Select>
        <Select
          aria-label="Airport size"
          value={type}
          onChange={(e) => setParams({ type: e.target.value || null })}
          className="h-10"
        >
          <option value="">All sizes</option>
          <option value="large">Large</option>
          <option value="medium">Medium</option>
          <option value="small">Small (scheduled)</option>
        </Select>
        <label className="flex h-10 items-center gap-2 rounded-md border border-border px-3 text-[13px] text-muted">
          <input
            type="checkbox"
            checked={scheduled}
            onChange={(e) => setParams({ scheduled: e.target.checked ? "1" : null })}
            className="accent-[var(--accent)]"
          />
          Scheduled service
        </label>
      </div>

      <p className="text-[13px] text-muted" aria-live="polite">
        {data ? `${formatNumber(data.total)} airports` : " "}
      </p>

      {error && !data ? (
        <ErrorState
          title="Airport directory unavailable"
          message={error}
          action={
            <Button variant="secondary" size="sm" onClick={reload}>
              Try again
            </Button>
          }
        />
      ) : loading && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState title="No airports match" description="Try a different name, code or remove a filter." />
      ) : (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-xs text-subtle">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Code
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Airport
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                  Location
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
                  ICAO
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                  Size
                </th>
              </tr>
            </thead>
            <tbody className={loading ? "opacity-60" : undefined}>
              {data?.items.map((airport) => (
                <tr
                  key={airport.ident}
                  className="border-b border-border bg-surface last:border-0 hover:bg-surface-hover"
                >
                  <td className="px-4 py-3 font-mono font-semibold text-fg">{airport.iata ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/airports/${airport.code}`}
                      className="font-medium text-fg hover:text-accent"
                    >
                      {airport.name}
                    </Link>
                    <span className="block text-xs text-subtle md:hidden">
                      {[airport.municipality, airport.country].filter(Boolean).join(", ")}
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 text-muted md:table-cell">
                    {[airport.municipality, airport.country].filter(Boolean).join(", ")}
                  </td>
                  <td className="hidden px-4 py-3 font-mono text-muted sm:table-cell">
                    {airport.icao ?? "—"}
                  </td>
                  <td className="hidden px-4 py-3 lg:table-cell">
                    <Badge tone={airport.type === "large" ? "accent" : "neutral"}>{airport.type}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setParams({ page: String(page - 1) })}
          >
            <ChevronLeft className="size-4" aria-hidden /> Previous
          </Button>
          <span className="tabular text-[13px] text-muted">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setParams({ page: String(page + 1) })}
          >
            Next <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}
    </div>
  );
}
