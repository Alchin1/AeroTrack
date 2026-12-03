"use client";

import { clsx } from "clsx";
import {
  Bell,
  BellOff,
  FolderOpen,
  History,
  Pencil,
  Plane,
  PlaneLanding,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge, Button, buttonClasses, Input, Panel, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useTrafficFeed } from "@/hooks/use-traffic-feed";
import { altitudeOf } from "@/lib/aircraft";
import { usePreferences } from "@/lib/preferences";
import type { Aircraft } from "@/lib/types";
import { formatAltitude } from "@/lib/units";
import {
  clearRecentViews,
  createCollection,
  deleteCollection,
  listCollections,
  listRecentViews,
  listSavedAircraft,
  listSavedAirports,
  removeFromCollection,
  removeSavedAircraft,
  removeSavedAirport,
  renameCollection,
  updateAircraftNote,
  type Collection,
  type RecentView,
  type SavedAircraft,
  type SavedAirport,
} from "@/lib/user-data";
import { useFlightAlerts } from "./use-flight-alerts";

type Tab = "aircraft" | "airports" | "collections" | "recent";

function relativeDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function LiveStatus({ state }: { state: Aircraft | undefined }) {
  const { units } = usePreferences();
  if (!state) return <Badge>Not tracked now</Badge>;
  if (state.on_ground) return <Badge tone="neutral">On ground</Badge>;
  return <Badge tone="success">Airborne · {formatAltitude(altitudeOf(state), units.altitude)}</Badge>;
}

function SavedAircraftList({ live }: { live: Map<string, Aircraft> }) {
  const [items, setItems] = useState<SavedAircraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const alerts = useFlightAlerts(live, items ?? []);

  const load = useCallback(() => {
    listSavedAircraft()
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <ErrorState title="Could not load saved aircraft" message={error} />;
  if (!items) return <Skeleton className="h-40 w-full" />;
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Plane className="size-6" aria-hidden />}
        title="No saved aircraft yet"
        description="Select an aircraft on the live map and choose Save to keep it here."
        action={
          <Link href="/map" className={buttonClasses("secondary", "sm")}>
            Open live map
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {alerts.supported && (
        <p className="text-[12px] text-subtle">
          Alerts notify you when a saved aircraft appears, takes off or lands. They work while AeroTrack is
          open in a browser tab
          {alerts.permission === "denied" ? " — notifications are blocked in your browser settings" : ""}.
        </p>
      )}
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {items.map((item) => {
          const state = live.get(item.icao24);
          const alertOn = alerts.enabled.has(item.icao24);
          return (
            <li key={item.id} className="bg-surface px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/aircraft/${item.icao24}`} className="font-medium text-fg hover:text-accent">
                    {state?.callsign ?? item.callsign ?? item.registration ?? item.icao24.toUpperCase()}
                  </Link>
                  <p className="truncate text-xs text-subtle">
                    {[item.icao24.toUpperCase(), item.registration, item.aircraft_type]
                      .filter(Boolean)
                      .join(" · ")}{" "}
                    · saved {relativeDate(item.created_at)}
                  </p>
                </div>
                <LiveStatus state={state} />
                <div className="flex gap-1">
                  {state && (
                    <Link href={`/map?ac=${item.icao24}`} className={buttonClasses("ghost", "sm")}>
                      Track
                    </Link>
                  )}
                  {alerts.supported && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-pressed={alertOn}
                      aria-label={alertOn ? "Turn off alerts" : "Turn on alerts"}
                      title={alertOn ? "Alerts on" : "Alerts off"}
                      onClick={() => alerts.toggle(item.icao24)}
                    >
                      {alertOn ? (
                        <Bell className="size-4 text-accent" aria-hidden />
                      ) : (
                        <BellOff className="size-4" aria-hidden />
                      )}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Edit note"
                    onClick={() => {
                      setEditing(item.id);
                      setNote(item.note ?? "");
                    }}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${item.icao24.toUpperCase()} from saved aircraft`}
                    onClick={async () => {
                      await removeSavedAircraft(item.icao24);
                      load();
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              </div>
              {editing === item.id ? (
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await updateAircraftNote(item.id, note.trim());
                    setEditing(null);
                    load();
                  }}
                >
                  <Input
                    value={note}
                    maxLength={500}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Add a note"
                    aria-label="Note"
                    autoFocus
                  />
                  <Button type="submit" size="sm">
                    Save
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                item.note && <p className="mt-1.5 text-[13px] text-muted">{item.note}</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SavedAirportsList() {
  const [items, setItems] = useState<SavedAirport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    listSavedAirports()
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  if (error) return <ErrorState title="Could not load saved airports" message={error} />;
  if (!items) return <Skeleton className="h-40 w-full" />;
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<PlaneLanding className="size-6" aria-hidden />}
        title="No bookmarked airports"
        description="Bookmark airports from their detail pages for quick access to weather and traffic."
        action={
          <Link href="/airports" className={buttonClasses("secondary", "sm")}>
            Browse airports
          </Link>
        }
      />
    );
  }
  return (
    <ul className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 bg-surface px-4 py-3">
          <span className="w-12 font-mono font-semibold text-fg">{item.airport_code}</span>
          <Link
            href={`/airports/${item.airport_code}`}
            className="min-w-0 flex-1 truncate text-[13px] text-muted hover:text-fg"
          >
            {item.name ?? item.airport_code}
          </Link>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${item.airport_code} from bookmarks`}
            onClick={async () => {
              await removeSavedAirport(item.airport_code);
              load();
            }}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function CollectionsManager() {
  const [items, setItems] = useState<Collection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const load = useCallback(() => {
    listCollections()
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <ErrorState title="Could not load collections" message={error} />;
  if (!items) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="space-y-5">
      <form
        className="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            await createCollection(name, description);
            setName("");
            setDescription("");
            load();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not create collection.");
          }
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Collection name"
          maxLength={80}
          aria-label="Collection name"
        />
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (optional)"
          maxLength={300}
          aria-label="Collection description"
        />
        <Button type="submit" disabled={!name.trim()}>
          <Plus className="size-4" aria-hidden /> Create
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="size-6" aria-hidden />}
          title="No collections yet"
          description="Group aircraft and airports — for example “Heavy jets I've seen” or “Trip to Tokyo”."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((collection) => (
            <Panel key={collection.id}>
              <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
                {renaming?.id === collection.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await renameCollection(collection.id, renaming.name, collection.description);
                      setRenaming(null);
                      load();
                    }}
                  >
                    <Input
                      value={renaming.name}
                      onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
                      maxLength={80}
                      aria-label="New collection name"
                      autoFocus
                      className="h-8"
                    />
                    <Button type="submit" size="sm">
                      Save
                    </Button>
                  </form>
                ) : (
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-fg">{collection.name}</h3>
                    {collection.description && (
                      <p className="text-xs text-subtle">{collection.description}</p>
                    )}
                  </div>
                )}
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Rename ${collection.name}`}
                    onClick={() => setRenaming({ id: collection.id, name: collection.name })}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${collection.name}`}
                    onClick={async () => {
                      if (!window.confirm(`Delete the collection “${collection.name}”?`)) return;
                      await deleteCollection(collection.id);
                      load();
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              </div>
              {collection.collection_items.length === 0 ? (
                <p className="px-4 py-4 text-[13px] text-muted">
                  Empty. Use the Collection button on aircraft and airport pages to add items.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {collection.collection_items.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                      {item.item_type === "aircraft" ? (
                        <Plane className="size-3.5 text-accent" aria-hidden />
                      ) : (
                        <PlaneLanding className="size-3.5 text-cyan" aria-hidden />
                      )}
                      <Link
                        href={
                          item.item_type === "aircraft"
                            ? `/aircraft/${item.item_ref}`
                            : `/airports/${item.item_ref}`
                        }
                        className="min-w-0 flex-1 truncate text-fg hover:text-accent"
                      >
                        {item.label ?? item.item_ref.toUpperCase()}
                      </Link>
                      <button
                        type="button"
                        className="text-subtle hover:text-fg"
                        aria-label={`Remove ${item.label ?? item.item_ref} from ${collection.name}`}
                        onClick={async () => {
                          await removeFromCollection(item.id);
                          load();
                        }}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}

function RecentList({ signedIn }: { signedIn: boolean }) {
  const [items, setItems] = useState<RecentView[] | null>(null);
  const load = useCallback(() => {
    listRecentViews(signedIn)
      .then(setItems)
      .catch(() => setItems([]));
  }, [signedIn]);
  useEffect(load, [load]);
  if (!items) return <Skeleton className="h-40 w-full" />;
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<History className="size-6" aria-hidden />}
        title="Nothing viewed yet"
        description="Aircraft and airports you open appear here."
      />
    );
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {items.map((item) => (
          <li
            key={`${item.item_type}-${item.item_ref}`}
            className="flex items-center gap-3 bg-surface px-4 py-2.5 text-[13px]"
          >
            {item.item_type === "aircraft" ? (
              <Plane className="size-4 text-accent" aria-hidden />
            ) : (
              <PlaneLanding className="size-4 text-cyan" aria-hidden />
            )}
            <Link
              href={
                item.item_type === "aircraft" ? `/aircraft/${item.item_ref}` : `/airports/${item.item_ref}`
              }
              className="min-w-0 flex-1 truncate font-medium text-fg hover:text-accent"
            >
              {item.label ?? item.item_ref.toUpperCase()}
            </Link>
            <span className="text-xs text-subtle">
              {new Date(item.viewed_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        size="sm"
        onClick={async () => {
          await clearRecentViews(signedIn);
          load();
        }}
      >
        Clear history
      </Button>
    </div>
  );
}

export function MyFlights() {
  const { configured, user, loading } = useAuth();
  const signedIn = Boolean(user);
  const [tab, setTab] = useState<Tab>("aircraft");
  const feed = useTrafficFeed(signedIn);
  const live = useMemo(() => new Map(feed.aircraft.map((a) => [a.icao24, a])), [feed.aircraft]);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (loading) return <Skeleton className="h-64 w-full" />;

  const tabs: { id: Tab; label: string }[] = signedIn
    ? [
        { id: "aircraft", label: "Saved aircraft" },
        { id: "airports", label: "Airports" },
        { id: "collections", label: "Collections" },
        { id: "recent", label: "Recently viewed" },
      ]
    : [{ id: "recent", label: "Recently viewed" }];
  const current = signedIn ? tab : "recent";

  return (
    <div className="space-y-6">
      {!signedIn && (
        <Panel className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div>
            <p className="text-sm font-medium text-fg">
              Save aircraft, bookmark airports and build collections
            </p>
            <p className="text-[13px] text-muted">
              {configured
                ? "Sign in to keep them in your account and access them on any device."
                : "User accounts are not configured on this deployment. Recently viewed items are kept in this browser."}
            </p>
          </div>
          {configured && (
            <div className="flex gap-2">
              <Link href="/login?next=/my-flights" className={buttonClasses("primary", "sm")}>
                Sign in
              </Link>
              <Link href="/register" className={buttonClasses("secondary", "sm")}>
                Create account
              </Link>
            </div>
          )}
        </Panel>
      )}
      <div
        role="tablist"
        aria-label="My Flights sections"
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {tabs.map((t, index) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={current === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={current === t.id ? 0 : -1}
            type="button"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const next = tabs[(index + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
              setTab(next.id);
              tabRefs.current[next.id]?.focus();
            }}
            className={clsx(
              "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              current === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${current}`} aria-labelledby={`tab-${current}`}>
        {current === "aircraft" && <SavedAircraftList live={live} />}
        {current === "airports" && <SavedAirportsList />}
        {current === "collections" && <CollectionsManager />}
        {current === "recent" && <RecentList signedIn={signedIn} />}
      </div>
    </div>
  );
}
