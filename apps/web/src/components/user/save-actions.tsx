"use client";

import { clsx } from "clsx";
import { Bookmark, BookmarkCheck, Check, FolderPlus, Link2, Loader2, Plus, Share2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { Button, buttonClasses, Input } from "@/components/ui/primitives";
import {
  addToCollection,
  createCollection,
  isAircraftSaved,
  isAirportSaved,
  listCollections,
  removeSavedAircraft,
  removeSavedAirport,
  saveAircraft,
  saveAirport,
  type Collection,
  type ItemType,
} from "@/lib/user-data";

type SaveTarget =
  | {
      type: "aircraft";
      icao24: string;
      callsign?: string | null;
      registration?: string | null;
      aircraftType?: string | null;
    }
  | { type: "airport"; code: string; name: string | null };

function SignInLink({ label }: { label: string }) {
  const pathname = usePathname();
  return (
    <Link href={`/login?next=${encodeURIComponent(pathname)}`} className={buttonClasses("secondary", "sm")}>
      <Bookmark className="size-3.5" aria-hidden /> {label}
    </Link>
  );
}

export function SaveButton({ target, compact = false }: { target: SaveTarget; compact?: boolean }) {
  const { configured, user } = useAuth();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = target.type === "aircraft" ? target.icao24 : target.code;

  useEffect(() => {
    if (!user) return;
    let active = true;
    (target.type === "aircraft" ? isAircraftSaved(key) : isAirportSaved(key))
      .then((value) => active && setSaved(value))
      .catch(() => active && setSaved(false));
    return () => {
      active = false;
    };
  }, [user, key, target.type]);

  if (!configured) return null;
  if (!user) return <SignInLink label="Sign in to save" />;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (saved) {
        if (target.type === "aircraft") await removeSavedAircraft(target.icao24);
        else await removeSavedAirport(target.code);
        setSaved(false);
      } else {
        if (target.type === "aircraft")
          await saveAircraft({
            icao24: target.icao24,
            callsign: target.callsign,
            registration: target.registration,
            aircraft_type: target.aircraftType,
          });
        else await saveAirport(target.code, target.name);
        setSaved(true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update saved items.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col">
      <Button
        variant={saved ? "primary" : "secondary"}
        size="sm"
        onClick={toggle}
        disabled={busy || saved === null}
        aria-pressed={Boolean(saved)}
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : saved ? (
          <BookmarkCheck className="size-3.5" aria-hidden />
        ) : (
          <Bookmark className="size-3.5" aria-hidden />
        )}
        {!compact && (saved ? "Saved" : "Save")}
        {compact && <span className="sr-only">{saved ? "Remove from saved" : "Save"}</span>}
      </Button>
      {error && (
        <span role="alert" className="mt-1 text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}

export function CollectionPicker({
  type,
  itemRef,
  label,
}: {
  type: ItemType;
  itemRef: string;
  label: string | null;
}) {
  const { configured, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !user) return;
    listCollections()
      .then(setCollections)
      .catch((e: Error) => setMessage(e.message));
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open, user]);

  if (!configured || !user) return null;

  const contains = (c: Collection) =>
    c.collection_items.some((i) => i.item_type === type && i.item_ref === itemRef);

  async function add(collection: Collection) {
    setBusy(true);
    try {
      await addToCollection(collection.id, { item_type: type, item_ref: itemRef, label });
      setMessage(`Added to “${collection.name}”.`);
      setCollections(await listCollections());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not add to collection.");
    } finally {
      setBusy(false);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const created = await createCollection(name);
      setName("");
      await add(created);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not create collection.");
      setBusy(false);
    }
  }

  return (
    <div className="relative" ref={ref}>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <FolderPlus className="size-3.5" aria-hidden /> Collection
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Add to collection"
          className="absolute right-0 z-40 mt-2 w-64 animate-fade-in rounded-lg border border-border bg-surface p-2 shadow-panel"
        >
          <p className="px-2 pb-1 text-xs font-medium text-subtle">Add to collection</p>
          {collections === null ? (
            <p className="px-2 py-2 text-xs text-muted">Loading…</p>
          ) : collections.length === 0 ? (
            <p className="px-2 py-2 text-xs text-muted">No collections yet.</p>
          ) : (
            <ul className="max-h-48 overflow-auto">
              {collections.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={busy || contains(c)}
                    onClick={() => add(c)}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-surface-hover disabled:opacity-60"
                  >
                    <span className="truncate">{c.name}</span>
                    {contains(c) && <Check className="size-3.5 text-success" aria-label="Already added" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={create} className="mt-2 flex gap-1.5 border-t border-border pt-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New collection"
              maxLength={80}
              className="h-8"
              aria-label="New collection name"
            />
            <Button type="submit" size="sm" disabled={busy || !name.trim()} aria-label="Create collection">
              <Plus className="size-3.5" aria-hidden />
            </Button>
          </form>
          {message && (
            <p role="status" className="px-2 pt-2 text-xs text-muted">
              {message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ShareButton({
  path,
  title,
  compact = false,
}: {
  path: string;
  title: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = new URL(path, window.location.origin).toString();
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // Fall back to copying when the share sheet is dismissed or unsupported.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", url);
    }
  }
  return (
    <button
      type="button"
      onClick={share}
      className={clsx(buttonClasses("secondary", "sm"))}
      aria-label={`Share link to ${title}`}
    >
      {copied ? (
        <Link2 className="size-3.5 text-success" aria-hidden />
      ) : (
        <Share2 className="size-3.5" aria-hidden />
      )}
      {!compact && (copied ? "Link copied" : "Share")}
    </button>
  );
}
