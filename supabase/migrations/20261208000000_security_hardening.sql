-- Security hardening for the public schema.
--
-- Fixes Supabase's "rls_disabled_in_public" finding: the API service creates its own
-- history tables (traffic_snapshots, position_reports) in the public schema, where
-- Supabase's default privileges made them readable and writable by anyone holding the
-- public (publishable/anon) key through the Data API. The API connects as the table
-- owner, which bypasses row-level security, so it keeps full access; flight data stays
-- public through the API's rate-limited endpoints.
--
-- The migration is idempotent and changes no data. It can be run again safely.

-- 1. API service tables: RLS on, no policies, no Data API privileges ---------------
do $$
declare
  t text;
begin
  foreach t in array array['traffic_snapshots', 'position_reports'] loop
    continue when to_regclass(format('public.%I', t)) is null;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end;
$$;

do $$
declare
  seq text;
begin
  for seq in
    select s.oid::regclass::text
    from pg_class s
    join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
    where s.relkind = 'S'
      and d.refobjid in (
        select oid from pg_class
        where relnamespace = 'public'::regnamespace
          and relname in ('traffic_snapshots', 'position_reports')
      )
  loop
    execute format('revoke all on sequence %s from anon, authenticated', seq);
  end loop;
end;
$$;

-- 2. Safety net: no table in the exposed schema may stay without RLS ---------------
-- A table with RLS and no policies denies every row to anon/authenticated; table
-- owners and the service role are unaffected.
do $$
declare
  t record;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  loop
    begin
      execute format('alter table public.%I enable row level security', t.relname);
      raise notice 'enabled row level security on public.%', t.relname;
    exception when insufficient_privilege then
      raise warning 'could not enable row level security on public.% (not owner)', t.relname;
    end;
  end loop;
end;
$$;

-- 3. User data: the Data API needs only row operations ------------------------------
-- TRUNCATE ignores row-level security, so the API roles must not hold it.
revoke truncate, references, trigger on table
  public.profiles, public.saved_aircraft, public.saved_airports,
  public.collections, public.collection_items, public.recent_views
  from anon, authenticated;

-- Contact messages are insert-only for everyone (the form inserts without reading
-- the row back); the project owner reads them in the dashboard.
revoke all on table public.contact_messages from anon, authenticated;
grant insert on table public.contact_messages to anon, authenticated;

-- 4. Collection items may only be moved between the owner's own collections --------
-- The existing restrictive policy covers inserts; updates could otherwise repoint an
-- item at another user's collection id.
drop policy if exists "Items reference own collections on update" on public.collection_items;
create policy "Items reference own collections on update" on public.collection_items
  as restrictive for update
  using (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())));

-- 5. Functions ---------------------------------------------------------------------
-- Pin the search path (Supabase lint "function_search_path_mutable").
alter function public.set_updated_at() set search_path = '';

