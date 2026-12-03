"use client";

import { clsx } from "clsx";
import { setPreferences, type Preferences } from "@/lib/preferences";
import { MAP_STYLES } from "./map-styles";

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-[13px] font-medium text-fg">{label}</span>
        {description && <span className="block text-xs text-subtle">{description}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={clsx(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent/50",
          checked ? "border-accent bg-accent" : "border-border-strong bg-surface-2",
        )}
      >
        <span
          className={clsx(
            "absolute top-0.5 size-3.5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </span>
    </label>
  );
}

export function LayersPanel({ preferences }: { preferences: Preferences }) {
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg">Map style</legend>
        <div className="grid grid-cols-2 gap-2">
          {Object.values(MAP_STYLES).map((style) => (
            <button
              key={style.id}
              type="button"
              aria-pressed={preferences.mapStyle === style.id}
              onClick={() => setPreferences({ mapStyle: style.id })}
              className={clsx(
                "rounded-md border px-3 py-2 text-left text-[13px] transition-colors",
                preferences.mapStyle === style.id
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-border text-muted hover:border-border-strong hover:text-fg",
              )}
            >
              {style.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg">View</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["mercator", "globe"] as const).map((projection) => (
            <button
              key={projection}
              type="button"
              aria-pressed={preferences.projection === projection}
              onClick={() => setPreferences({ projection })}
              className={clsx(
                "rounded-md border px-3 py-2 text-[13px] transition-colors",
                preferences.projection === projection
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-border text-muted hover:border-border-strong hover:text-fg",
              )}
            >
              {projection === "mercator" ? "2D map" : "3D globe"}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="divide-y divide-border">
        <Toggle
          label="Airports"
          checked={preferences.showAirports}
          onChange={(v) => setPreferences({ showAirports: v })}
        />
        <Toggle
          label="Flight trail"
          description="Positions recorded for the selected aircraft"
          checked={preferences.showTrails}
          onChange={(v) => setPreferences({ showTrails: v })}
        />
        <Toggle
          label="Callsign labels"
          description="Visible from regional zoom"
          checked={preferences.showLabels}
          onChange={(v) => setPreferences({ showLabels: v })}
        />
        <Toggle
          label="Cluster aircraft"
          description="Group dense traffic at world zoom"
          checked={preferences.clusterAircraft}
          onChange={(v) => setPreferences({ clusterAircraft: v })}
        />
        <Toggle
          label="Traffic density heatmap"
          checked={preferences.showHeatmap}
          onChange={(v) => setPreferences({ showHeatmap: v })}
        />
      </div>
    </div>
  );
}
