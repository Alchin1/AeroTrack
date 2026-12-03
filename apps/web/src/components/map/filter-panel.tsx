"use client";

import { RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { Button, Input, Select } from "@/components/ui/primitives";
import {
  ALTITUDE_LIMIT_FT,
  CATEGORY_LABELS,
  DEFAULT_FILTERS,
  SPEED_LIMIT_KT,
  type AircraftFilters,
} from "@/lib/aircraft";
import type { Aircraft } from "@/lib/types";
import { formatNumber } from "@/lib/units";

function RangeField({
  label,
  unit,
  min,
  max,
  limit,
  step,
  onChange,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  limit: number;
  step: number;
  onChange: (min: number, max: number) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="flex w-full justify-between text-[13px] font-medium text-fg">
        <span>{label}</span>
        <span className="tabular font-normal text-muted">
          {formatNumber(min)} – {max >= limit ? "any" : formatNumber(max)} {unit}
        </span>
      </legend>
      <label className="flex items-center gap-2 text-xs text-subtle">
        <span className="w-8">Min</span>
        <input
          type="range"
          min={0}
          max={limit}
          step={step}
          value={min}
          onChange={(e) => onChange(Math.min(Number(e.target.value), max), max)}
          className="w-full accent-[var(--accent)]"
          aria-label={`Minimum ${label.toLowerCase()} (${unit})`}
        />
      </label>
      <label className="flex items-center gap-2 text-xs text-subtle">
        <span className="w-8">Max</span>
        <input
          type="range"
          min={0}
          max={limit}
          step={step}
          value={max}
          onChange={(e) => onChange(min, Math.max(Number(e.target.value), min))}
          className="w-full accent-[var(--accent)]"
          aria-label={`Maximum ${label.toLowerCase()} (${unit})`}
        />
      </label>
    </fieldset>
  );
}

export function FilterPanel({
  filters,
  onChange,
  aircraft,
  matchCount,
}: {
  filters: AircraftFilters;
  onChange: (filters: AircraftFilters) => void;
  aircraft: Aircraft[];
  matchCount: number;
}) {
  const countries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of aircraft)
      if (a.origin_country) counts.set(a.origin_country, (counts.get(a.origin_country) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [aircraft]);
  const categoriesPresent = useMemo(() => {
    const set = new Set<number>();
    for (const a of aircraft) if (a.category) set.add(a.category);
    return [...set].sort((a, b) => a - b);
  }, [aircraft]);

  const update = (partial: Partial<AircraftFilters>) => onChange({ ...filters, ...partial });

  return (
    <div className="space-y-5">
      <p className="text-[13px] text-muted">
        Showing <span className="tabular font-medium text-fg">{formatNumber(matchCount)}</span> of{" "}
        <span className="tabular">{formatNumber(aircraft.length)}</span> aircraft
      </p>

      <fieldset className="flex gap-4 text-[13px]">
        <legend className="sr-only">Flight status</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={filters.showAirborne}
            onChange={(e) => update({ showAirborne: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          Airborne
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={filters.showGround}
            onChange={(e) => update({ showGround: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          On ground
        </label>
      </fieldset>

      <RangeField
        label="Altitude"
        unit="ft"
        min={filters.altitudeMin}
        max={filters.altitudeMax}
        limit={ALTITUDE_LIMIT_FT}
        step={1000}
        onChange={(altitudeMin, altitudeMax) => update({ altitudeMin, altitudeMax })}
      />
      <RangeField
        label="Ground speed"
        unit="kt"
        min={filters.speedMin}
        max={filters.speedMax}
        limit={SPEED_LIMIT_KT}
        step={10}
        onChange={(speedMin, speedMax) => update({ speedMin, speedMax })}
      />

      <div className="space-y-1.5">
        <label htmlFor="filter-airline" className="text-[13px] font-medium text-fg">
          Airline (ICAO designator)
        </label>
        <Input
          id="filter-airline"
          value={filters.airline}
          maxLength={3}
          placeholder="e.g. BAW, DAL, UAE"
          onChange={(e) => update({ airline: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })}
        />
        <p className="text-xs text-subtle">Matched against airline-style callsigns.</p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="filter-country" className="text-[13px] font-medium text-fg">
          Country of registration
        </label>
        <Select
          id="filter-country"
          value={filters.country}
          onChange={(e) => update({ country: e.target.value })}
        >
          <option value="">All countries</option>
          {countries.map(([country, count]) => (
            <option key={country} value={country}>
              {country} ({count})
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="filter-category" className="text-[13px] font-medium text-fg">
          Aircraft category
        </label>
        <Select
          id="filter-category"
          value={filters.categories[0] ?? ""}
          onChange={(e) => update({ categories: e.target.value ? [Number(e.target.value)] : [] })}
        >
          <option value="">All (including unknown)</option>
          {categoriesPresent.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c] ?? `Category ${c}`}
            </option>
          ))}
        </Select>
        <p className="text-xs text-subtle">
          Only some transponders broadcast a category, so filtering by category hides aircraft whose type is
          unknown.
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="filter-squawk" className="text-[13px] font-medium text-fg">
          Squawk code
        </label>
        <Input
          id="filter-squawk"
          value={filters.squawk}
          inputMode="numeric"
          maxLength={4}
          placeholder="e.g. 7700"
          onChange={(e) => update({ squawk: e.target.value.replace(/[^0-7]/g, "") })}
        />
      </div>

      <Button variant="secondary" size="sm" onClick={() => onChange(DEFAULT_FILTERS)} className="w-full">
        <RotateCcw className="size-3.5" aria-hidden /> Reset filters
      </Button>
    </div>
  );
}
