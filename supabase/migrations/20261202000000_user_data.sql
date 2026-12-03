-- AeroTrack user data schema.
-- Every table is protected by row-level security so that users can only read and
-- modify their own rows using the public (publishable/anon) API key.

-- Profiles ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  home_airport text check (char_length(home_airport) <= 10),
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Profiles are viewable by their owner"
  on public.profiles for select using ((select auth.uid()) = id);
create policy "Profiles are insertable by their owner"
  on public.profiles for insert with check ((select auth.uid()) = id);
create policy "Profiles are updatable by their owner"
  on public.profiles for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when a user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Saved aircraft ---------------------------------------------------------------
create table if not exists public.saved_aircraft (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  icao24 text not null check (icao24 ~ '^[0-9a-f]{6}$'),
  callsign text check (char_length(callsign) <= 10),
  registration text check (char_length(registration) <= 16),
  aircraft_type text check (char_length(aircraft_type) <= 80),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (user_id, icao24)
);

-- Saved airports ---------------------------------------------------------------
create table if not exists public.saved_airports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  airport_code text not null check (char_length(airport_code) between 2 and 10),
  name text check (char_length(name) <= 160),
  created_at timestamptz not null default now(),
  unique (user_id, airport_code)
);

-- Collections ------------------------------------------------------------------
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger collections_updated_at before update on public.collections
  for each row execute function public.set_updated_at();

create table if not exists public.collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_type text not null check (item_type in ('aircraft', 'airport')),
  item_ref text not null check (char_length(item_ref) between 2 and 10),
  label text check (char_length(label) <= 160),
  created_at timestamptz not null default now(),
  unique (collection_id, item_type, item_ref)
);

-- Recently viewed --------------------------------------------------------------
create table if not exists public.recent_views (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_type text not null check (item_type in ('aircraft', 'airport')),
  item_ref text not null check (char_length(item_ref) between 2 and 10),
  label text check (char_length(label) <= 160),
  viewed_at timestamptz not null default now(),
  primary key (user_id, item_type, item_ref)
);

create index if not exists recent_views_user_time on public.recent_views (user_id, viewed_at desc);
create index if not exists collection_items_collection on public.collection_items (collection_id);

-- Owner-only policies for user-owned tables -----------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['saved_aircraft', 'saved_airports', 'collections', 'collection_items', 'recent_views']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Owner can read" on public.%I for select using ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owner can insert" on public.%I for insert with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owner can update" on public.%I for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owner can delete" on public.%I for delete using ((select auth.uid()) = user_id)', t);
  end loop;
end;
$$;

-- Collection items must belong to a collection owned by the same user.
create policy "Items reference own collections" on public.collection_items
  as restrictive for insert
  with check (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())));

-- Contact messages -------------------------------------------------------------
-- Anyone may submit a message; nobody can read messages through the public API.
-- The project owner reads them from the Supabase dashboard.
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  email text not null check (char_length(email) between 3 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  subject text not null check (char_length(subject) between 1 and 150),
  message text not null check (char_length(message) between 10 and 5000),
  created_at timestamptz not null default now()
);

alter table public.contact_messages enable row level security;

create policy "Anyone can submit contact messages"
  on public.contact_messages for insert to anon, authenticated with check (true);
