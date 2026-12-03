/**
 * Access to user-owned data stored in Supabase (protected by row-level security).
 * Recently viewed items are also kept in localStorage so they work without an account.
 */
import { getSupabase } from "./supabase";

export type ItemType = "aircraft" | "airport";

export interface SavedAircraft {
  id: string;
  icao24: string;
  callsign: string | null;
  registration: string | null;
  aircraft_type: string | null;
  note: string | null;
  created_at: string;
}

export interface SavedAirport {
  id: string;
  airport_code: string;
  name: string | null;
  created_at: string;
}

export interface CollectionItem {
  id: string;
  collection_id: string;
  item_type: ItemType;
  item_ref: string;
  label: string | null;
  created_at: string;
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  collection_items: CollectionItem[];
}

export interface RecentView {
  item_type: ItemType;
  item_ref: string;
  label: string | null;
  viewed_at: string;
}

export class NotSignedInError extends Error {
  constructor() {
    super("Sign in to save items to your account.");
    this.name = "NotSignedInError";
  }
}

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Accounts are not configured on this deployment.");
  return supabase;
}

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// ------------------------------------------------------------------ aircraft
export async function listSavedAircraft(): Promise<SavedAircraft[]> {
  return unwrap(await client().from("saved_aircraft").select("*").order("created_at", { ascending: false }));
}

export async function saveAircraft(item: {
  icao24: string;
  callsign?: string | null;
  registration?: string | null;
  aircraft_type?: string | null;
}): Promise<void> {
  unwrap(
    await client()
      .from("saved_aircraft")
      .upsert(
        {
          icao24: item.icao24.toLowerCase(),
          callsign: item.callsign ?? null,
          registration: item.registration ?? null,
          aircraft_type: item.aircraft_type ?? null,
        },
        { onConflict: "user_id,icao24" },
      ),
  );
}

export async function updateAircraftNote(id: string, note: string): Promise<void> {
  unwrap(
    await client()
      .from("saved_aircraft")
      .update({ note: note || null })
      .eq("id", id),
  );
}

export async function removeSavedAircraft(icao24: string): Promise<void> {
  unwrap(await client().from("saved_aircraft").delete().eq("icao24", icao24.toLowerCase()));
}

export async function isAircraftSaved(icao24: string): Promise<boolean> {
  const { count, error } = await client()
    .from("saved_aircraft")
    .select("id", { count: "exact", head: true })
    .eq("icao24", icao24.toLowerCase());
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

// ------------------------------------------------------------------ airports
export async function listSavedAirports(): Promise<SavedAirport[]> {
  return unwrap(await client().from("saved_airports").select("*").order("created_at", { ascending: false }));
}

export async function saveAirport(code: string, name: string | null): Promise<void> {
  unwrap(
    await client()
      .from("saved_airports")
      .upsert({ airport_code: code.toUpperCase(), name }, { onConflict: "user_id,airport_code" }),
  );
}

export async function removeSavedAirport(code: string): Promise<void> {
  unwrap(await client().from("saved_airports").delete().eq("airport_code", code.toUpperCase()));
}

export async function isAirportSaved(code: string): Promise<boolean> {
  const { count, error } = await client()
    .from("saved_airports")
    .select("id", { count: "exact", head: true })
    .eq("airport_code", code.toUpperCase());
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

// --------------------------------------------------------------- collections
export async function listCollections(): Promise<Collection[]> {
  return unwrap(
    await client()
      .from("collections")
      .select("*, collection_items(*)")
      .order("updated_at", { ascending: false }),
  );
}

export async function createCollection(name: string, description?: string): Promise<Collection> {
  return unwrap(
    await client()
      .from("collections")
      .insert({ name: name.trim(), description: description?.trim() || null })
      .select("*, collection_items(*)")
      .single(),
  );
}

export async function renameCollection(id: string, name: string, description?: string | null) {
  unwrap(
    await client()
      .from("collections")
      .update({ name: name.trim(), description: description?.trim() || null })
      .eq("id", id),
  );
}

export async function deleteCollection(id: string): Promise<void> {
  unwrap(await client().from("collections").delete().eq("id", id));
}

export async function addToCollection(
  collectionId: string,
  item: { item_type: ItemType; item_ref: string; label?: string | null },
): Promise<void> {
  unwrap(
    await client()
      .from("collection_items")
      .upsert(
        { collection_id: collectionId, ...item, label: item.label ?? null },
        { onConflict: "collection_id,item_type,item_ref" },
      ),
  );
  // Touch the collection so it sorts as recently updated.
  await client().from("collections").update({ updated_at: new Date().toISOString() }).eq("id", collectionId);
}

export async function removeFromCollection(itemId: string): Promise<void> {
  unwrap(await client().from("collection_items").delete().eq("id", itemId));
}

// -------------------------------------------------------------- recent views
const RECENT_KEY = "aerotrack:recent";
const RECENT_LIMIT = 30;

export function readLocalRecent(): RecentView[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as RecentView[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRecent(items: RecentView[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, RECENT_LIMIT)));
  } catch {
    // ignore storage failures
  }
}

export async function recordRecentView(
  item: { item_type: ItemType; item_ref: string; label?: string | null },
  signedIn: boolean,
): Promise<void> {
  const entry: RecentView = {
    item_type: item.item_type,
    item_ref: item.item_ref,
    label: item.label ?? null,
    viewed_at: new Date().toISOString(),
  };
  writeLocalRecent([
    entry,
    ...readLocalRecent().filter((r) => !(r.item_type === entry.item_type && r.item_ref === entry.item_ref)),
  ]);
  const supabase = getSupabase();
  if (!supabase || !signedIn) return;
  await supabase
    .from("recent_views")
    .upsert(
      {
        item_type: entry.item_type,
        item_ref: entry.item_ref,
        label: entry.label,
        viewed_at: entry.viewed_at,
      },
      { onConflict: "user_id,item_type,item_ref" },
    );
}

export async function listRecentViews(signedIn: boolean): Promise<RecentView[]> {
  const supabase = getSupabase();
  if (!supabase || !signedIn) return readLocalRecent();
  return unwrap(
    await supabase
      .from("recent_views")
      .select("item_type,item_ref,label,viewed_at")
      .order("viewed_at", { ascending: false })
      .limit(RECENT_LIMIT),
  );
}

export async function clearRecentViews(signedIn: boolean): Promise<void> {
  writeLocalRecent([]);
  const supabase = getSupabase();
  if (!supabase || !signedIn) return;
  const { data } = await supabase.auth.getUser();
  if (data.user) unwrap(await supabase.from("recent_views").delete().eq("user_id", data.user.id));
}

// ---------------------------------------------------------------- profile
export interface Profile {
  id: string;
  display_name: string | null;
  home_airport: string | null;
  preferences: Record<string, unknown>;
}

export async function getProfile(userId: string): Promise<Profile | null> {
  return unwrap(await client().from("profiles").select("*").eq("id", userId).maybeSingle());
}

export async function updateProfile(
  userId: string,
  update: Partial<Pick<Profile, "display_name" | "home_airport" | "preferences">>,
): Promise<void> {
  unwrap(
    await client()
      .from("profiles")
      .upsert({ id: userId, ...update }),
  );
}
