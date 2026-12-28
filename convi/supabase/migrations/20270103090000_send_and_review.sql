-- =====================================================================
-- Send & review: independent copies with change proposals
-- Run in the Supabase SQL editor AFTER 20270101090000_live_screen_access.sql.
-- Safe to run more than once.
--
-- Design (see README "Send & review"):
-- - A transfer is a SNAPSHOT of one item, built here in SQL from a whitelist of
--   fields per type. Accepting it creates a new, separate item in the recipient's
--   account. Nobody gets read access to anyone's tables because of this feature.
-- - The two copies stay linked (snr_links). Child rows (email addresses, phones,
--   bubbles, stops) are paired through opaque link keys (snr_keys), so neither side
--   ever sees the other side's row ids.
-- - A change proposal carries the base (last common version) and the proposed
--   version. The reviewer accepts all, accepts selected changes, or rejects.
--   Applying is one transaction with an optimistic check (hash of the item as the
--   reviewer saw it), and the old version is kept in snr_versions.
-- - The browser has NO rights on these tables. Reads go through the security
--   definer functions below (scoped to sharing_caller(), which is null in
--   "Open as user" mode and for disabled accounts); writes go through server code
--   with the service key. Admins get nothing.
-- - Tables use sender_id / owner_id etc. instead of user_id, so export/import,
--   act-as policies and admin_delete_user_data leave them alone; their foreign
--   keys cascade when an account is deleted.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------
do $$
declare
  need text[] := array[
    'email_people.user_id', 'email_people.name', 'email_people.description', 'email_people.phone',
    'email_addresses.user_id', 'email_addresses.person_id', 'email_addresses.email', 'email_addresses.label',
    'contacts.user_id', 'contacts.name', 'contacts.notes',
    'contact_phones.user_id', 'contact_phones.contact_id', 'contact_phones.number_e164', 'contact_phones.label',
    'contact_emails.user_id', 'contact_emails.contact_id', 'contact_emails.email', 'contact_emails.label',
    'places.user_id', 'places.folder_id', 'places.name', 'places.destination', 'places.description',
    'places.map_url', 'places.phone', 'places.latitude', 'places.longitude', 'places.district',
    'places.cadaster', 'places.city',
    'hot_locations.user_id', 'hot_locations.name', 'hot_locations.description', 'hot_locations.city',
    'hot_locations.latitude', 'hot_locations.longitude', 'hot_locations.accuracy_m',
    'books.user_id', 'books.title',
    'pages.user_id', 'pages.book_id', 'pages.title', 'pages.position',
    'bubbles.user_id', 'bubbles.page_id', 'bubbles.type', 'bubbles.content', 'bubbles.position',
    'task_details.bubble_id', 'task_details.is_done', 'task_details.due_at',
    'link_details.bubble_id', 'link_details.url', 'link_details.title', 'link_details.favicon_url',
    'link_details.description',
    'reminder_details.bubble_id', 'reminder_details.remind_at', 'reminder_details.is_sent',
    'saved_maps.user_id', 'saved_maps.name', 'saved_maps.mode', 'saved_maps.origin', 'saved_maps.stops'
  ];
  missing text[] := '{}';
  x text;
begin
  if to_regprocedure('public.sharing_overview()') is null or to_regprocedure('public.sharing_caller()') is null then
    raise exception 'Run supabase/migrations/20270101090000_live_screen_access.sql first.';
  end if;
  foreach x in array need loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = split_part(x, '.', 1) and column_name = split_part(x, '.', 2)
    ) then
      missing := missing || x;
    end if;
  end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'Send & review needs these columns, which are missing: %', array_to_string(missing, ', ');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
create table if not exists public.snr_links (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map')),
  a_user uuid not null references auth.users (id) on delete cascade, -- the original sender
  a_item uuid not null,
  b_user uuid not null references auth.users (id) on delete cascade, -- the one who accepted
  b_item uuid not null,
  agreed jsonb not null,        -- last common version (in link keys)
  agreed_hash text not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  end_reason text,
  check (a_user <> b_user)
);
create index if not exists snr_links_a_idx on public.snr_links (a_user, kind, a_item) where ended_at is null;
create index if not exists snr_links_b_idx on public.snr_links (b_user, kind, b_item) where ended_at is null;
create index if not exists snr_links_a_item_idx on public.snr_links (kind, a_item);
create index if not exists snr_links_b_item_idx on public.snr_links (kind, b_item);
create index if not exists snr_links_ended_by_idx on public.snr_links (ended_by);
-- an item is linked with one person at most once; a received copy has exactly one link
create unique index if not exists snr_links_pair_uniq on public.snr_links (kind, a_item, b_user) where ended_at is null;
create unique index if not exists snr_links_copy_uniq on public.snr_links (kind, b_item) where ended_at is null;

-- Pairs each child row (address, phone, bubble, stop) of the two copies through an opaque key
create table if not exists public.snr_keys (
  link_id uuid not null references public.snr_links (id) on delete cascade,
  coll text not null,
  key text not null,
  a_row text,
  b_row text,
  primary key (link_id, coll, key)
);
create index if not exists snr_keys_a_idx on public.snr_keys (link_id, coll, a_row);
create index if not exists snr_keys_b_idx on public.snr_keys (link_id, coll, b_row);

create table if not exists public.snr_transfers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map')),
  item_id uuid not null,            -- the sender's item (never shown to the recipient)
  snapshot jsonb not null,          -- children carry link keys only
  sender_rows jsonb not null default '{}'::jsonb, -- key -> sender's row id (never returned to the browser)
  message text check (message is null or char_length(message) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled')),
  expires_at timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  link_id uuid references public.snr_links (id) on delete set null,
  new_item_id uuid,                 -- the recipient's copy (only shown to the recipient)
  check (sender_id <> recipient_id)
);
create index if not exists snr_transfers_recipient_idx on public.snr_transfers (recipient_id, status, created_at desc);
create index if not exists snr_transfers_sender_idx on public.snr_transfers (sender_id, status, created_at desc);
create index if not exists snr_transfers_item_idx on public.snr_transfers (kind, item_id);
create index if not exists snr_transfers_link_idx on public.snr_transfers (link_id);

create table if not exists public.snr_proposals (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.snr_links (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  base jsonb not null,
  base_hash text not null,
  proposed jsonb not null,
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'partially_accepted', 'rejected', 'withdrawn', 'expired', 'cancelled')),
  expires_at timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  applied text[] not null default '{}',
  result_seen boolean not null default false,
  check (from_user <> to_user)
);
create index if not exists snr_proposals_to_idx on public.snr_proposals (to_user, status, created_at desc);
create index if not exists snr_proposals_from_idx on public.snr_proposals (from_user, status, created_at desc);
create index if not exists snr_proposals_link_idx on public.snr_proposals (link_id, status);

create table if not exists public.snr_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  item_id uuid not null,
  snapshot jsonb not null, -- the owner's own version (own row ids)
  reason text not null check (reason in ('accepted', 'partially_accepted', 'restore', 'before_restore')),
  proposal_id uuid references public.snr_proposals (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists snr_versions_item_idx on public.snr_versions (owner_id, kind, item_id, created_at desc);
create index if not exists snr_versions_proposal_idx on public.snr_versions (proposal_id);

create table if not exists public.snr_prefs (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  receive boolean not null default true,
  push_transfers boolean not null default false,
  push_proposals boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.snr_blocks (
  owner_id uuid not null references auth.users (id) on delete cascade,
  other_id uuid not null references auth.users (id) on delete cascade,
  level text not null check (level in ('mute', 'block')),
  created_at timestamptz not null default now(),
  primary key (owner_id, other_id),
  check (owner_id <> other_id)
);
create index if not exists snr_blocks_other_idx on public.snr_blocks (other_id);

-- The browser gets no rights on these tables. The SELECT policies only matter if a
-- grant is ever added by mistake: then each person still sees only their own rows.
do $$
declare
  t text;
begin
  foreach t in array array['snr_links', 'snr_keys', 'snr_transfers', 'snr_proposals', 'snr_versions',
                           'snr_prefs', 'snr_blocks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists snr_participants on public.%I', t);
  end loop;
end;
$$;
create policy snr_participants on public.snr_links for select to authenticated
  using ((select public.sharing_caller()) in (a_user, b_user));
create policy snr_participants on public.snr_transfers for select to authenticated
  using ((select public.sharing_caller()) in (sender_id, recipient_id));
create policy snr_participants on public.snr_proposals for select to authenticated
  using ((select public.sharing_caller()) in (from_user, to_user));
create policy snr_participants on public.snr_versions for select to authenticated
  using (owner_id = (select public.sharing_caller()));
create policy snr_participants on public.snr_prefs for select to authenticated
  using (owner_id = (select public.sharing_caller()));
create policy snr_participants on public.snr_blocks for select to authenticated
  using (owner_id = (select public.sharing_caller()));
-- snr_keys: no policy at all (row ids of both sides)

-- ---------------------------------------------------------------------
-- 2. Snapshots (the whitelist lives here)
-- ---------------------------------------------------------------------
create or replace function public.snr_root_table(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'email_person' then 'email_people'
    when 'contact' then 'contacts'
    when 'place' then 'places'
    when 'hot_location' then 'hot_locations'
    when 'page' then 'pages'
    when 'saved_map' then 'saved_maps'
  end;
$$;

-- The owner's own version of an item: {v, kind, fields, children: {coll: [{k: own row id, ...}]}}.
-- null when the item doesn't exist or isn't p_owner's.
create or replace function public.snr_local(p_kind text, p_item uuid, p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r jsonb;
begin
  if p_kind = 'email_person' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', e.name, 'description', e.description, 'phone', e.phone),
      'children', jsonb_build_object('addresses', coalesce((
        select jsonb_agg(jsonb_build_object('k', a.id::text, 'email', a.email, 'label', a.label) order by a.id::text)
        from public.email_addresses a where a.person_id = e.id and a.user_id = p_owner), '[]'::jsonb)))
    into r from public.email_people e where e.id = p_item and e.user_id = p_owner;
  elsif p_kind = 'contact' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', c.name, 'notes', c.notes),
      'children', jsonb_build_object(
        'phones', coalesce((
          select jsonb_agg(jsonb_build_object('k', x.id::text, 'number', x.number_e164, 'label', x.label) order by x.id::text)
          from public.contact_phones x where x.contact_id = c.id and x.user_id = p_owner), '[]'::jsonb),
        'emails', coalesce((
          select jsonb_agg(jsonb_build_object('k', x.id::text, 'email', x.email, 'label', x.label) order by x.id::text)
          from public.contact_emails x where x.contact_id = c.id and x.user_id = p_owner), '[]'::jsonb)))
    into r from public.contacts c where c.id = p_item and c.user_id = p_owner;
  elsif p_kind = 'place' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', p.name, 'destination', p.destination, 'description', p.description,
        'map_url', p.map_url, 'phone', p.phone, 'latitude', p.latitude, 'longitude', p.longitude,
        'district', p.district, 'cadaster', p.cadaster, 'city', p.city),
      'children', '{}'::jsonb)
    into r from public.places p where p.id = p_item and p.user_id = p_owner;
  elsif p_kind = 'hot_location' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', h.name, 'description', h.description, 'city', h.city,
        'latitude', h.latitude, 'longitude', h.longitude, 'accuracy_m', h.accuracy_m),
      'children', '{}'::jsonb)
    into r from public.hot_locations h where h.id = p_item and h.user_id = p_owner;
  elsif p_kind = 'page' then
    -- reminders carry their text and time only: never is_sent or anything about delivery
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('title', pg.title),
      'children', jsonb_build_object('bubbles', coalesce((
        select jsonb_agg(jsonb_build_object(
          'k', b.id::text, 'type', b.type, 'content', b.content, 'position', b.position,
          'done', case when b.type = 'task' then t.is_done end,
          'due_at', case when b.type = 'task' then t.due_at end,
          'url', case when b.type = 'link' then l.url end,
          'link_title', case when b.type = 'link' then l.title end,
          'favicon_url', case when b.type = 'link' then l.favicon_url end,
          'description', case when b.type = 'link' then l.description end,
          'remind_at', case when b.type = 'reminder' then rd.remind_at end
        ) order by b.id::text)
        from public.bubbles b
        left join public.task_details t on t.bubble_id = b.id
        left join public.link_details l on l.bubble_id = b.id
        left join public.reminder_details rd on rd.bubble_id = b.id
        where b.page_id = pg.id and b.user_id = p_owner), '[]'::jsonb)))
    into r from public.pages pg where pg.id = p_item and pg.user_id = p_owner;
  elsif p_kind = 'saved_map' then
    -- never the origin (the owner's own GPS position) or stop links to the owner's places
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', m.name, 'mode', m.mode),
      'children', jsonb_build_object('stops', coalesce((
        select jsonb_agg(jsonb_build_object(
          'k', coalesce(s.x ->> 'id', 'stop' || s.o::text),
          'lat', case when jsonb_typeof(s.x -> 'lat') = 'number' then (s.x ->> 'lat')::float8 end,
          'lng', case when jsonb_typeof(s.x -> 'lng') = 'number' then (s.x ->> 'lng')::float8 end,
          'label', coalesce(s.x ->> 'label', ''),
          'position', (s.o - 1)::int
        ) order by coalesce(s.x ->> 'id', 'stop' || s.o::text))
        from jsonb_array_elements(case when jsonb_typeof(m.stops) = 'array' then m.stops else '[]'::jsonb end)
             with ordinality as s(x, o)
        where jsonb_typeof(s.x) = 'object'), '[]'::jsonb)))
    into r from public.saved_maps m where m.id = p_item and m.user_id = p_owner;
  end if;
  return r;
end;
$$;

-- Where an item lives in the app: its folder (places) or book (pages)
create or replace function public.snr_parent(p_kind text, p_item uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'place' then (select x.folder_id from public.places x where x.id = p_item)
    when 'page' then (select x.book_id from public.pages x where x.id = p_item)
  end;
$$;

create or replace function public.snr_hash(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$ select md5(coalesce(p::text, '')); $$;

create or replace function public.snr_title(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(coalesce(nullif(btrim(p -> 'fields' ->> 'name'), ''), nullif(btrim(p -> 'fields' ->> 'title'), ''), 'Untitled'), 200);
$$;

-- Children sorted by key, so equal versions always have equal hashes
create or replace function public.snr_canon(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p is null or jsonb_typeof(p -> 'children') <> 'object' then p
    else jsonb_set(p, '{children}', coalesce((
      select jsonb_object_agg(c.key, case when jsonb_typeof(c.value) = 'array' then
               (select coalesce(jsonb_agg(e order by e ->> 'k'), '[]'::jsonb) from jsonb_array_elements(c.value) e)
             else c.value end)
      from jsonb_each(p -> 'children') c), '{}'::jsonb)) end;
$$;

-- An own version, translated to link keys (children sorted by key).
-- p_create: give unpaired rows a new key; otherwise they get "mine:<own id>" (only ever shown to the owner).
create or replace function public.snr_keyed(p_link uuid, p_side text, p_local jsonb, p_create boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_coll text;
  v_arr jsonb;
  v_el jsonb;
  v_key text;
  v_res jsonb;
begin
  if p_local is null then return null; end if;
  for v_coll, v_arr in select * from jsonb_each(coalesce(p_local -> 'children', '{}'::jsonb)) loop
    v_res := '[]'::jsonb;
    for v_el in select * from jsonb_array_elements(v_arr) loop
      v_key := null;
      select k.key into v_key from public.snr_keys k
      where k.link_id = p_link and k.coll = v_coll
        and (case when p_side = 'a' then k.a_row else k.b_row end) = v_el ->> 'k'
      limit 1;
      if v_key is null then
        if p_create then
          v_key := gen_random_uuid()::text;
          insert into public.snr_keys (link_id, coll, key, a_row, b_row)
          values (p_link, v_coll, v_key,
                  case when p_side = 'a' then v_el ->> 'k' end, case when p_side = 'b' then v_el ->> 'k' end);
        else
          v_key := 'mine:' || (v_el ->> 'k');
        end if;
      end if;
      v_res := v_res || jsonb_build_array(v_el || jsonb_build_object('k', v_key));
    end loop;
    v_out := v_out || jsonb_build_object(v_coll,
      (select coalesce(jsonb_agg(e order by e ->> 'k'), '[]'::jsonb) from jsonb_array_elements(v_res) e));
  end loop;
  return jsonb_set(p_local, '{children}', v_out);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Validation and writing (again a whitelist: unknown keys are ignored)
-- ---------------------------------------------------------------------
create or replace function public.snr_bad(p_what text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'bad_snapshot: %', p_what using errcode = 'P0001';
end;
$$;

-- Text field: trimmed, empty -> null, max length, optionally required
create or replace function public.snr_t(j jsonb, f text, maxlen int, required boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if j ? f and jsonb_typeof(j -> f) not in ('string', 'null') then perform public.snr_bad(f); end if;
  v := nullif(btrim(j ->> f), '');
  if v is null and required then perform public.snr_bad(f || ' is required'); end if;
  if char_length(v) > maxlen then perform public.snr_bad(f || ' is too long'); end if;
  return v;
end;
$$;

create or replace function public.snr_num(j jsonb, f text, lo float8, hi float8)
returns float8
language plpgsql
immutable
set search_path = ''
as $$
declare
  v float8;
begin
  if not (j ? f) or jsonb_typeof(j -> f) = 'null' then return null; end if;
  if jsonb_typeof(j -> f) <> 'number' then perform public.snr_bad(f); end if;
  v := (j ->> f)::float8;
  if v < lo or v > hi then perform public.snr_bad(f || ' is out of range'); end if;
  return v;
end;
$$;

create or replace function public.snr_ts(j jsonb, f text)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := public.snr_t(j, f, 40);
begin
  if v is null then return null; end if;
  begin
    return v::timestamptz;
  exception when others then
    perform public.snr_bad(f);
  end;
  return null;
end;
$$;

create or replace function public.snr_url(j jsonb, f text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := public.snr_t(j, f, 2000);
begin
  if v is not null and v !~* '^https?://' then perform public.snr_bad(f || ' must be a web link'); end if;
  return v;
end;
$$;

create or replace function public.snr_children(p_snap jsonb, p_coll text, p_max int)
returns setof jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  arr jsonb := coalesce(p_snap -> 'children' -> p_coll, '[]'::jsonb);
  el jsonb;
begin
  if jsonb_typeof(arr) <> 'array' then perform public.snr_bad(p_coll); end if;
  if jsonb_array_length(arr) > p_max then perform public.snr_bad('too many ' || p_coll); end if;
  for el in select * from jsonb_array_elements(arr) loop
    if jsonb_typeof(el) <> 'object' or jsonb_typeof(el -> 'k') <> 'string' or char_length(el ->> 'k') > 80 then
      perform public.snr_bad(p_coll);
    end if;
    return next el;
  end loop;
end;
$$;

-- Validates a whole snapshot without writing (send, propose and apply all call it)
create or replace function public.snr_check(p_kind text, p_snap jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  f jsonb := p_snap -> 'fields';
  el jsonb;
  seen text[] := '{}';
  v text;
begin
  if jsonb_typeof(p_snap) <> 'object' or jsonb_typeof(f) <> 'object' or (p_snap ->> 'kind') is distinct from p_kind then
    perform public.snr_bad('shape');
  end if;
  if octet_length(p_snap::text) > 262144 then perform public.snr_bad('too large'); end if;
  if p_kind = 'email_person' then
    perform public.snr_t(f, 'name', 200, true), public.snr_t(f, 'description', 5000), public.snr_t(f, 'phone', 40);
    for el in select * from public.snr_children(p_snap, 'addresses', 50) loop
      v := lower(public.snr_t(el, 'email', 254, true));
      if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or v = any (seen) then perform public.snr_bad('email'); end if;
      seen := seen || v;
      perform public.snr_t(el, 'label', 60);
    end loop;
  elsif p_kind = 'contact' then
    perform public.snr_t(f, 'name', 200, true), public.snr_t(f, 'notes', 5000);
    for el in select * from public.snr_children(p_snap, 'phones', 50) loop
      if public.snr_t(el, 'number', 40, true) !~ '^\+?[0-9]{3,20}$' then perform public.snr_bad('phone'); end if;
      perform public.snr_t(el, 'label', 60);
    end loop;
    for el in select * from public.snr_children(p_snap, 'emails', 50) loop
      if public.snr_t(el, 'email', 254, true) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform public.snr_bad('email'); end if;
      perform public.snr_t(el, 'label', 60);
    end loop;
  elsif p_kind = 'place' then
    perform public.snr_t(f, 'name', 200, true), public.snr_t(f, 'destination', 500),
            public.snr_t(f, 'description', 5000), public.snr_url(f, 'map_url'), public.snr_t(f, 'phone', 40),
            public.snr_num(f, 'latitude', -90, 90), public.snr_num(f, 'longitude', -180, 180),
            public.snr_t(f, 'district', 80), public.snr_t(f, 'cadaster', 80), public.snr_t(f, 'city', 80);
  elsif p_kind = 'hot_location' then
    perform public.snr_t(f, 'name', 200, true), public.snr_t(f, 'description', 5000), public.snr_t(f, 'city', 80),
            public.snr_num(f, 'latitude', -90, 90), public.snr_num(f, 'longitude', -180, 180),
            public.snr_num(f, 'accuracy_m', 0, 1000000);
  elsif p_kind = 'page' then
    perform public.snr_t(f, 'title', 200);
    for el in select * from public.snr_children(p_snap, 'bubbles', 500) loop
      if (el ->> 'type') is null or (el ->> 'type') not in ('text', 'task', 'link', 'reminder') then
        perform public.snr_bad('bubble type');
      end if;
      perform public.snr_t(el, 'content', 10000, true), public.snr_num(el, 'position', 0, 100000),
              public.snr_ts(el, 'due_at'), public.snr_ts(el, 'remind_at'), public.snr_url(el, 'url'),
              public.snr_t(el, 'link_title', 300), public.snr_url(el, 'favicon_url'),
              public.snr_t(el, 'description', 5000);
      if el ? 'done' and jsonb_typeof(el -> 'done') not in ('boolean', 'null') then perform public.snr_bad('done'); end if;
      if el ->> 'type' = 'reminder' and public.snr_ts(el, 'remind_at') is null then perform public.snr_bad('remind_at'); end if;
      if el ->> 'type' = 'link' and public.snr_url(el, 'url') is null then perform public.snr_bad('url'); end if;
    end loop;
  elsif p_kind = 'saved_map' then
    perform public.snr_t(f, 'name', 200);
    if coalesce(f ->> 'mode', 'off') not in ('off', 'origin', 'free') then perform public.snr_bad('mode'); end if;
    for el in select * from public.snr_children(p_snap, 'stops', 100) loop
      if public.snr_num(el, 'lat', -90, 90) is null or public.snr_num(el, 'lng', -180, 180) is null then
        perform public.snr_bad('stop');
      end if;
      perform public.snr_t(el, 'label', 200), public.snr_num(el, 'position', 0, 100000);
    end loop;
  else
    perform public.snr_bad('kind');
  end if;
end;
$$;

-- Which of the owner's own child rows a snapshot child stands for (null: a new row).
-- With a link: the link key's row on my side ("mine:<id>" is my own unpaired row);
-- without a link (history restore): k is my own row id.
create or replace function public.snr_own_row(p_link uuid, p_side text, p_coll text, p_k text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_k like 'mine:%' then substr(p_k, 6)
    when p_link is null then p_k
    else (select case when p_side = 'a' then k.a_row else k.b_row end
          from public.snr_keys k where k.link_id = p_link and k.coll = p_coll and k.key = p_k)
  end;
$$;

create or replace function public.snr_pair(p_link uuid, p_side text, p_coll text, p_k text, p_row text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.snr_keys (link_id, coll, key, a_row, b_row)
  select p_link, p_coll, p_k, case when p_side = 'a' then p_row end, case when p_side = 'b' then p_row end
  where p_link is not null and p_k not like 'mine:%'
  on conflict (link_id, coll, key) do update
    set a_row = case when p_side = 'a' then excluded.a_row else public.snr_keys.a_row end,
        b_row = case when p_side = 'b' then excluded.b_row else public.snr_keys.b_row end;
$$;

-- Writes a version onto the owner's existing item: whitelisted fields, and the child rows
-- matched by key (update), added (insert) or dropped (delete). Validates first.
-- p_arm: reminders that are new or moved to a future time are armed (otherwise they stay off).
create or replace function public.snr_write(
  p_kind text, p_item uuid, p_owner uuid, p_snap jsonb, p_link uuid, p_side text, p_arm boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb := p_snap -> 'fields';
  el jsonb;
  r text;
  rid uuid;
  kept uuid[] := '{}';
  kept_t text[] := '{}';
  v_stops jsonb := '[]'::jsonb;
  cur_stops jsonb;
  old_stop jsonb;
  old_at timestamptz;
  old_sent boolean;
  new_at timestamptz;
begin
  perform public.snr_check(p_kind, p_snap);

  if p_kind = 'email_person' then
    update public.email_people set name = public.snr_t(f, 'name', 200, true),
      description = public.snr_t(f, 'description', 5000), phone = public.snr_t(f, 'phone', 40)
    where id = p_item and user_id = p_owner;
    for el in select * from public.snr_children(p_snap, 'addresses', 50) loop
      r := public.snr_own_row(p_link, p_side, 'addresses', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.email_addresses set email = public.snr_t(el, 'email', 254, true), label = public.snr_t(el, 'label', 60)
        where id = r::uuid and person_id = p_item and user_id = p_owner returning id into rid;
      end if;
      if rid is null then
        insert into public.email_addresses (user_id, person_id, email, label)
        values (p_owner, p_item, public.snr_t(el, 'email', 254, true), public.snr_t(el, 'label', 60))
        returning id into rid;
        perform public.snr_pair(p_link, p_side, 'addresses', el ->> 'k', rid::text);
      end if;
      kept := kept || rid;
    end loop;
    delete from public.email_addresses where person_id = p_item and user_id = p_owner and not (id = any (kept));

  elsif p_kind = 'contact' then
    update public.contacts set name = public.snr_t(f, 'name', 200, true), notes = public.snr_t(f, 'notes', 5000)
    where id = p_item and user_id = p_owner;
    for el in select * from public.snr_children(p_snap, 'phones', 50) loop
      r := public.snr_own_row(p_link, p_side, 'phones', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.contact_phones set number_e164 = public.snr_t(el, 'number', 40, true),
          label = coalesce(public.snr_t(el, 'label', 60), '')
        where id = r::uuid and contact_id = p_item and user_id = p_owner returning id into rid;
      end if;
      if rid is null then
        insert into public.contact_phones (user_id, contact_id, number_e164, label)
        values (p_owner, p_item, public.snr_t(el, 'number', 40, true), coalesce(public.snr_t(el, 'label', 60), ''))
        returning id into rid;
        perform public.snr_pair(p_link, p_side, 'phones', el ->> 'k', rid::text);
      end if;
      kept := kept || rid;
    end loop;
    delete from public.contact_phones where contact_id = p_item and user_id = p_owner and not (id = any (kept));
    kept := '{}';
    for el in select * from public.snr_children(p_snap, 'emails', 50) loop
      r := public.snr_own_row(p_link, p_side, 'emails', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.contact_emails set email = public.snr_t(el, 'email', 254, true),
          label = coalesce(public.snr_t(el, 'label', 60), '')
        where id = r::uuid and contact_id = p_item and user_id = p_owner returning id into rid;
      end if;
      if rid is null then
        insert into public.contact_emails (user_id, contact_id, email, label)
        values (p_owner, p_item, public.snr_t(el, 'email', 254, true), coalesce(public.snr_t(el, 'label', 60), ''))
        returning id into rid;
        perform public.snr_pair(p_link, p_side, 'emails', el ->> 'k', rid::text);
      end if;
      kept := kept || rid;
    end loop;
    delete from public.contact_emails where contact_id = p_item and user_id = p_owner and not (id = any (kept));

  elsif p_kind = 'place' then
    update public.places set name = public.snr_t(f, 'name', 200, true),
      destination = public.snr_t(f, 'destination', 500), description = public.snr_t(f, 'description', 5000),
      map_url = public.snr_url(f, 'map_url'), phone = public.snr_t(f, 'phone', 40),
      latitude = public.snr_num(f, 'latitude', -90, 90), longitude = public.snr_num(f, 'longitude', -180, 180),
      district = public.snr_t(f, 'district', 80), cadaster = public.snr_t(f, 'cadaster', 80),
      city = public.snr_t(f, 'city', 80)
    where id = p_item and user_id = p_owner;

  elsif p_kind = 'hot_location' then
    update public.hot_locations set name = public.snr_t(f, 'name', 200, true),
      description = public.snr_t(f, 'description', 5000), city = public.snr_t(f, 'city', 80),
      latitude = public.snr_num(f, 'latitude', -90, 90), longitude = public.snr_num(f, 'longitude', -180, 180),
      accuracy_m = round(public.snr_num(f, 'accuracy_m', 0, 1000000))
    where id = p_item and user_id = p_owner;

  elsif p_kind = 'page' then
    update public.pages set title = coalesce(public.snr_t(f, 'title', 200), 'Untitled')
    where id = p_item and user_id = p_owner;
    for el in select * from public.snr_children(p_snap, 'bubbles', 500) loop
      r := public.snr_own_row(p_link, p_side, 'bubbles', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.bubbles set type = el ->> 'type', content = public.snr_t(el, 'content', 10000, true),
          position = coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int
        where id = r::uuid and page_id = p_item and user_id = p_owner returning id into rid;
      end if;
      if rid is null then
        insert into public.bubbles (user_id, page_id, type, content, position)
        values (p_owner, p_item, el ->> 'type', public.snr_t(el, 'content', 10000, true),
                coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int)
        returning id into rid;
        perform public.snr_pair(p_link, p_side, 'bubbles', el ->> 'k', rid::text);
      end if;
      kept := kept || rid;

      -- the reminder's delivery state is mine: kept when the time didn't change
      old_at := null;
      old_sent := null;
      select rd.remind_at, rd.is_sent into old_at, old_sent from public.reminder_details rd where rd.bubble_id = rid;
      delete from public.task_details where bubble_id = rid;
      delete from public.link_details where bubble_id = rid;
      delete from public.reminder_details where bubble_id = rid;
      if el ->> 'type' = 'task' then
        insert into public.task_details (bubble_id, is_done, due_at)
        values (rid, coalesce((el ->> 'done')::boolean, false), public.snr_ts(el, 'due_at'));
      elsif el ->> 'type' = 'link' then
        insert into public.link_details (bubble_id, url, title, favicon_url, description)
        values (rid, public.snr_url(el, 'url'), public.snr_t(el, 'link_title', 300),
                public.snr_url(el, 'favicon_url'), public.snr_t(el, 'description', 5000));
      elsif el ->> 'type' = 'reminder' then
        new_at := public.snr_ts(el, 'remind_at');
        insert into public.reminder_details (bubble_id, remind_at, is_sent)
        values (rid, new_at,
                case when old_at is not null and old_at = new_at then old_sent
                     else not (coalesce(p_arm, false) and new_at > now()) end);
      end if;
    end loop;
    delete from public.bubbles where page_id = p_item and user_id = p_owner and not (id = any (kept));

  elsif p_kind = 'saved_map' then
    select m.stops into cur_stops from public.saved_maps m where m.id = p_item and m.user_id = p_owner;
    if jsonb_typeof(cur_stops) <> 'array' then cur_stops := '[]'::jsonb; end if;
    for el in
      select c.e from public.snr_children(p_snap, 'stops', 100) as c(e)
      order by coalesce((c.e ->> 'position')::float8, 0), c.e ->> 'k'
    loop
      r := public.snr_own_row(p_link, p_side, 'stops', el ->> 'k');
      old_stop := null;
      if r is not null then
        select x into old_stop from jsonb_array_elements(cur_stops) x where x ->> 'id' = r limit 1;
      end if;
      if old_stop is null then
        r := gen_random_uuid()::text;
        perform public.snr_pair(p_link, p_side, 'stops', el ->> 'k', r);
      end if;
      kept_t := kept_t || r;
      -- my own stop keeps its link to my saved place
      v_stops := v_stops || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id', r,
        'lat', public.snr_num(el, 'lat', -90, 90),
        'lng', public.snr_num(el, 'lng', -180, 180),
        'label', coalesce(public.snr_t(el, 'label', 200), ''),
        'itemKey', old_stop ->> 'itemKey')));
    end loop;
    update public.saved_maps set name = coalesce(public.snr_t(f, 'name', 200), 'Untitled map'),
      mode = coalesce(f ->> 'mode', 'off'), stops = v_stops, updated_at = now()
    where id = p_item and user_id = p_owner;
  end if;
end;
$$;

-- A new, empty item of p_kind owned by p_owner, ready for snr_write. p_parent: folder (place)
-- or book (page) of the owner; null = single location / a "Received" book.
create or replace function public.snr_new_item(p_kind text, p_owner uuid, p_snap jsonb, p_parent uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb := p_snap -> 'fields';
  v_id uuid;
  book uuid := p_parent;
begin
  if p_kind = 'email_person' then
    insert into public.email_people (user_id, name) values (p_owner, public.snr_t(f, 'name', 200, true)) returning email_people.id into v_id;
  elsif p_kind = 'contact' then
    insert into public.contacts (user_id, name) values (p_owner, public.snr_t(f, 'name', 200, true)) returning contacts.id into v_id;
  elsif p_kind = 'place' then
    if p_parent is not null and not exists (select 1 from public.folders x where x.id = p_parent and x.user_id = p_owner) then
      perform public.snr_bad('folder');
    end if;
    insert into public.places (user_id, folder_id, name, latitude, longitude)
    values (p_owner, p_parent, public.snr_t(f, 'name', 200, true),
            public.snr_num(f, 'latitude', -90, 90), public.snr_num(f, 'longitude', -180, 180))
    returning places.id into v_id;
  elsif p_kind = 'hot_location' then
    insert into public.hot_locations (user_id, name, latitude, longitude)
    values (p_owner, public.snr_t(f, 'name', 200, true),
            public.snr_num(f, 'latitude', -90, 90), public.snr_num(f, 'longitude', -180, 180))
    returning hot_locations.id into v_id;
  elsif p_kind = 'page' then
    if book is not null and not exists (select 1 from public.books x where x.id = book and x.user_id = p_owner) then
      perform public.snr_bad('book');
    end if;
    if book is null then
      select x.id into book from public.books x where x.user_id = p_owner and x.title = 'Received' limit 1;
    end if;
    if book is null then
      insert into public.books (user_id, title) values (p_owner, 'Received') returning books.id into book;
    end if;
    insert into public.pages (user_id, book_id, title, position)
    values (p_owner, book, coalesce(public.snr_t(f, 'title', 200), 'Untitled'),
            coalesce((select max(x.position) + 1 from public.pages x where x.book_id = book), 0))
    returning pages.id into v_id;
  elsif p_kind = 'saved_map' then
    insert into public.saved_maps (user_id, name, mode, origin, stops)
    values (p_owner, coalesce(public.snr_t(f, 'name', 200), 'Untitled map'), 'off', null, '[]'::jsonb)
    returning saved_maps.id into v_id;
  else
    perform public.snr_bad('kind');
  end if;
  return v_id;
end;
$$;

-- Locks the owner's item row (so a stale tab and a second apply wait and then see the change)
create or replace function public.snr_lock_item(p_kind text, p_item uuid, p_owner uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_it boolean;
begin
  execute format('select true from public.%I where id = $1 and user_id = $2 for update', public.snr_root_table(p_kind))
    into found_it using p_item, p_owner;
  return coalesce(found_it, false);
end;
$$;

-- Keeps the last 20 versions per item, and none older than 90 days
create or replace function public.snr_keep_version(
  p_owner uuid, p_kind text, p_item uuid, p_snap jsonb, p_reason text, p_proposal uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- clock time, so versions made in one transaction still keep their order
  insert into public.snr_versions (owner_id, kind, item_id, snapshot, reason, proposal_id, created_at)
  values (p_owner, p_kind, p_item, p_snap, p_reason, p_proposal, clock_timestamp());
  delete from public.snr_versions v
  where v.owner_id = p_owner and v.kind = p_kind and v.item_id = p_item
    and (v.created_at < now() - interval '90 days'
         or v.id not in (select x.id from public.snr_versions x
                         where x.owner_id = p_owner and x.kind = p_kind and x.item_id = p_item
                         order by x.created_at desc, x.id limit 20));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Who may send to whom
-- ---------------------------------------------------------------------
create or replace function public.snr_connected(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.connections c where c.user_a = least(p_a, p_b) and c.user_b = greatest(p_a, p_b))
      or exists (select 1 from public.group_members x join public.group_members y on y.group_id = x.group_id
                 where x.member_id = p_a and y.member_id = p_b);
$$;

-- Can p_from send something to p_to right now? (active, connected, receiving, not blocked)
create or replace function public.snr_can_reach(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_from <> p_to
     and public.sharing_active_user(p_from)
     and public.sharing_active_user(p_to)
     and public.snr_connected(p_from, p_to)
     and coalesce((select p.receive from public.snr_prefs p where p.owner_id = p_to), true)
     and not exists (select 1 from public.snr_blocks b where b.owner_id = p_to and b.other_id = p_from and b.level = 'block');
$$;

-- Should p_to get a push for this? (opted in for the type, and p_from isn't muted)
create or replace function public.snr_wants_push(p_from uuid, p_to uuid, p_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when p_type = 'transfer' then p.push_transfers else p.push_proposals end
                   from public.snr_prefs p where p.owner_id = p_to), false)
     and not exists (select 1 from public.snr_blocks b where b.owner_id = p_to and b.other_id = p_from);
$$;

create or replace function public.snr_expire(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.snr_transfers set status = 'expired', decided_at = now()
  where status = 'pending' and expires_at <= now() and p_user in (sender_id, recipient_id);
  update public.snr_proposals set status = 'expired', decided_at = now()
  where status = 'pending' and expires_at <= now() and p_user in (from_user, to_user);
$$;

create or replace function public.snr_side(p_link public.snr_links, p_user uuid)
returns text
language sql
immutable
set search_path = ''
as $$ select case when p_user = p_link.a_user then 'a' when p_user = p_link.b_user then 'b' end; $$;

-- ---------------------------------------------------------------------
-- 5. Server-only actions. p_actor is the user the server verified from the session.
--    Each returns {"ok": true, ...} or {"ok": false, "code": "..."}.
-- ---------------------------------------------------------------------
create or replace function public.snr_send(p_actor uuid, p_to uuid, p_kind text, p_item uuid, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local jsonb;
  snap jsonb;
  v_rows jsonb := '{}'::jsonb;
  v_coll text;
  arr jsonb;
  el jsonb;
  k text;
  outc jsonb;
  outr jsonb;
  tid uuid;
  msg text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if p_kind not in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map') then
    return public.sharing_fail('bad_kind');
  end if;
  if char_length(msg) > 500 then return public.sharing_fail('bad_note'); end if;
  -- the same neutral answer for not connected, not receiving, blocked or disabled
  if not public.snr_can_reach(p_actor, p_to) then return public.sharing_fail('cannot_send'); end if;
  v_local := public.snr_local(p_kind, p_item, p_actor);
  if v_local is null then return public.sharing_fail('not_found'); end if;
  perform public.snr_expire(p_actor);

  if exists (select 1 from public.snr_transfers t where t.sender_id = p_actor and t.recipient_id = p_to
             and t.kind = p_kind and t.item_id = p_item and t.status = 'pending') then
    return public.sharing_fail('already_sent');
  end if;
  if exists (select 1 from public.snr_links l where l.ended_at is null and l.kind = p_kind
             and ((l.a_user = p_actor and l.a_item = p_item and l.b_user = p_to)
               or (l.b_user = p_actor and l.b_item = p_item and l.a_user = p_to))) then
    return public.sharing_fail('already_linked');
  end if;
  if (select count(*) from public.snr_transfers t where t.sender_id = p_actor and t.status = 'pending') >= 30 then
    return public.sharing_fail('too_many_pending');
  end if;
  if (select count(*) from public.snr_transfers t where t.recipient_id = p_to and t.status = 'pending') >= 50 then
    return public.sharing_fail('cannot_send');
  end if;
  if (select count(*) from public.snr_transfers t where t.sender_id = p_actor and t.recipient_id = p_to
      and t.created_at > now() - interval '1 day') >= 10 then
    return public.sharing_fail('too_many_today');
  end if;

  -- fresh opaque keys for the children; the sender's row ids stay in sender_rows
  outc := '{}'::jsonb;
  for v_coll, arr in select * from jsonb_each(v_local -> 'children') loop
    outr := '[]'::jsonb;
    for el in select * from jsonb_array_elements(arr) loop
      k := gen_random_uuid()::text;
      v_rows := jsonb_set(v_rows, array[v_coll], coalesce(v_rows -> v_coll, '{}'::jsonb) || jsonb_build_object(k, el ->> 'k'));
      outr := outr || jsonb_build_array(el || jsonb_build_object('k', k));
    end loop;
    outc := outc || jsonb_build_object(v_coll, outr);
  end loop;
  snap := jsonb_set(v_local, '{children}', outc);
  begin
    perform public.snr_check(p_kind, snap);
  exception when sqlstate 'P0001' then
    return public.sharing_fail('bad_snapshot');
  end;

  insert into public.snr_transfers (sender_id, recipient_id, kind, item_id, snapshot, sender_rows, message)
  values (p_actor, p_to, p_kind, p_item, snap, v_rows, msg)
  returning id into tid;
  perform public.sharing_log(p_actor, 'snr.send', p_actor, p_to, null, null, null,
                             jsonb_build_object('kind', p_kind, 'transfer', tid));
  return jsonb_build_object('ok', true, 'id', tid, 'push', public.snr_wants_push(p_actor, p_to, 'transfer'));
end;
$$;

-- Accept (creates the recipient's own copy and the link) or decline. One transaction.
create or replace function public.snr_answer_transfer(
  p_actor uuid, p_id uuid, p_accept boolean, p_parent uuid, p_arm boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.snr_transfers;
  new_id uuid;
  lid uuid;
  v_coll text;
  m jsonb;
  k text;
  v_agreed jsonb;
  sender_has boolean;
begin
  select * into t from public.snr_transfers where id = p_id and recipient_id = p_actor for update;
  if t.id is null then return public.sharing_fail('not_found'); end if;
  if t.status = 'pending' and t.expires_at <= now() then
    update public.snr_transfers set status = 'expired', decided_at = now() where id = t.id;
    return public.sharing_fail('expired');
  end if;
  if t.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  if not public.sharing_active_user(p_actor) or not public.sharing_active_user(t.sender_id) then
    return public.sharing_fail('unavailable');
  end if;

  if not p_accept then
    update public.snr_transfers set status = 'declined', decided_at = now() where id = t.id;
    perform public.sharing_log(p_actor, 'snr.decline', t.sender_id, p_actor, null, null, null,
                               jsonb_build_object('kind', t.kind, 'transfer', t.id));
    return jsonb_build_object('ok', true, 'accepted', false);
  end if;
  if exists (select 1 from public.snr_blocks b where b.owner_id = p_actor and b.other_id = t.sender_id and b.level = 'block') then
    return public.sharing_fail('unavailable');
  end if;

  begin
    perform public.snr_check(t.kind, t.snapshot);
    new_id := public.snr_new_item(t.kind, p_actor, t.snapshot, p_parent);
    -- the sender's item may have been deleted since: then it's a plain copy, without a link
    sender_has := public.snr_local(t.kind, t.item_id, t.sender_id) is not null
      and not exists (select 1 from public.snr_links l where l.ended_at is null and l.kind = t.kind
                      and l.a_item = t.item_id and l.b_user = p_actor);
    if sender_has then
      insert into public.snr_links (kind, a_user, a_item, b_user, b_item, agreed, agreed_hash)
      values (t.kind, t.sender_id, t.item_id, p_actor, new_id, t.snapshot, public.snr_hash(t.snapshot))
      returning id into lid;
      for v_coll, m in select * from jsonb_each(t.sender_rows) loop
        for k in select * from jsonb_object_keys(m) loop
          insert into public.snr_keys (link_id, coll, key, a_row) values (lid, v_coll, k, m ->> k)
          on conflict do nothing;
        end loop;
      end loop;
    end if;
    perform public.snr_write(t.kind, new_id, p_actor, t.snapshot, lid, 'b', p_arm);
  exception when sqlstate 'P0001' then
    return public.sharing_fail('bad_snapshot');
  end;

  if lid is not null then
    v_agreed := public.snr_keyed(lid, 'b', public.snr_local(t.kind, new_id, p_actor), true);
    update public.snr_links set agreed = v_agreed, agreed_hash = public.snr_hash(v_agreed) where id = lid;
  end if;
  update public.snr_transfers set status = 'accepted', decided_at = now(), link_id = lid, new_item_id = new_id
  where id = t.id;
  perform public.sharing_log(p_actor, 'snr.accept', t.sender_id, p_actor, null, null, null,
                             jsonb_build_object('kind', t.kind, 'transfer', t.id, 'linked', lid is not null));
  return jsonb_build_object('ok', true, 'accepted', true, 'item_id', new_id, 'kind', t.kind, 'linked', lid is not null,
                            'parent_id', public.snr_parent(t.kind, new_id),
                            'cadaster', case when t.kind = 'place' then t.snapshot -> 'fields' ->> 'cadaster' end,
                            'district', case when t.kind = 'place' then t.snapshot -> 'fields' ->> 'district' end);
end;
$$;

create or replace function public.snr_withdraw_transfer(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.snr_transfers;
begin
  select * into t from public.snr_transfers where id = p_id and sender_id = p_actor for update;
  if t.id is null then return public.sharing_fail('not_found'); end if;
  if t.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  update public.snr_transfers set status = 'withdrawn', decided_at = now() where id = t.id;
  perform public.sharing_log(p_actor, 'snr.withdraw', p_actor, t.recipient_id, null, null, null,
                             jsonb_build_object('kind', t.kind, 'transfer', t.id));
  return jsonb_build_object('ok', true);
end;
$$;

-- Send my current version of a linked item to the other side for review
create or replace function public.snr_propose(p_actor uuid, p_link uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.snr_links;
  side text;
  other uuid;
  item uuid;
  proposed jsonb;
  pid uuid;
  n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into l from public.snr_links where id = p_link and ended_at is null for update;
  side := public.snr_side(l, p_actor);
  if l.id is null or side is null then return public.sharing_fail('not_found'); end if;
  if char_length(n) > 500 then return public.sharing_fail('bad_note'); end if;
  other := case when side = 'a' then l.b_user else l.a_user end;
  item := case when side = 'a' then l.a_item else l.b_item end;
  if not public.snr_can_reach(p_actor, other) then return public.sharing_fail('cannot_send'); end if;
  if public.snr_local(l.kind, item, p_actor) is null then return public.sharing_fail('not_found'); end if;
  perform public.snr_expire(p_actor);
  if (select count(*) from public.snr_proposals p where p.link_id = l.id and p.from_user = p_actor
      and p.created_at > now() - interval '1 day') >= 5 then
    return public.sharing_fail('too_many_today');
  end if;

  proposed := public.snr_keyed(l.id, side, public.snr_local(l.kind, item, p_actor), true);
  if public.snr_hash(proposed) = l.agreed_hash then return public.sharing_fail('no_changes'); end if;
  begin
    perform public.snr_check(l.kind, proposed);
  exception when sqlstate 'P0001' then
    return public.sharing_fail('bad_snapshot');
  end;

  -- a newer proposal replaces my previous pending one on this link
  update public.snr_proposals set status = 'withdrawn', decided_at = now(),
    decision_note = 'Replaced by a newer proposal.'
  where link_id = l.id and from_user = p_actor and status = 'pending';

  insert into public.snr_proposals (link_id, from_user, to_user, base, base_hash, proposed, note)
  values (l.id, p_actor, other, l.agreed, l.agreed_hash, proposed, n)
  returning id into pid;
  perform public.sharing_log(p_actor, 'snr.propose', other, other, null, null, null,
                             jsonb_build_object('kind', l.kind, 'proposal', pid));
  return jsonb_build_object('ok', true, 'id', pid, 'to', other, 'push', public.snr_wants_push(p_actor, other, 'proposal'));
end;
$$;

-- What the review screen and the server's merge need. Only the recipient gets "current".
create or replace function public.snr_review_for(p_actor uuid, p_proposal uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.snr_proposals;
  l public.snr_links;
  side text;
  item uuid;
  v_local jsonb;
  v_cur jsonb;
  st text;
begin
  if p_actor is null then return null; end if;
  select * into p from public.snr_proposals where id = p_proposal and p_actor in (from_user, to_user);
  if p.id is null then return null; end if;
  select * into l from public.snr_links where id = p.link_id;
  side := public.snr_side(l, p_actor);
  st := case when p.status = 'pending' and p.expires_at <= now() then 'expired' else p.status end;
  if st = 'pending' and l.ended_at is not null then st := 'cancelled'; end if;
  if p_actor = p.to_user then
    item := case when side = 'a' then l.a_item else l.b_item end;
    v_local := public.snr_local(l.kind, item, p_actor);
    v_cur := public.snr_keyed(l.id, side, v_local, false);
  end if;
  return jsonb_build_object(
    'id', p.id, 'link_id', l.id, 'kind', l.kind, 'status', st, 'incoming', p_actor = p.to_user,
    'from_name', public.sharing_name(p.from_user), 'to_name', public.sharing_name(p.to_user),
    'note', p.note, 'decision_note', p.decision_note, 'applied', to_jsonb(p.applied),
    'created_at', p.created_at, 'expires_at', p.expires_at, 'decided_at', p.decided_at,
    'base', p.base, 'proposed', p.proposed,
    'item_id', item, 'parent_id', public.snr_parent(l.kind, item), 'current', v_cur,
    'current_hash', case when v_local is not null then public.snr_hash(v_local) end,
    'conflict', v_cur is not null and public.snr_hash(v_cur) <> p.base_hash,
    'paused', not public.sharing_active_user(p.from_user)
  );
end;
$$;

-- Apply a proposal. p_mode 'all': my item becomes exactly the proposed version.
-- p_mode 'selected': p_merged is my version with the chosen changes (built by the server
-- from this proposal), p_agreed the base with the same changes (the new common version).
-- p_expected: hash of my item as the review screen showed it (stale tab check).
create or replace function public.snr_apply(
  p_actor uuid, p_proposal uuid, p_expected text, p_mode text, p_applied text[],
  p_merged jsonb, p_agreed jsonb, p_complete boolean, p_arm boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.snr_proposals;
  l public.snr_links;
  side text;
  item uuid;
  v_local jsonb;
  target jsonb;
  v_agreed jsonb;
  st text;
begin
  select * into p from public.snr_proposals where id = p_proposal and to_user = p_actor for update;
  if p.id is null then return public.sharing_fail('not_found'); end if;
  if p.status = 'pending' and p.expires_at <= now() then
    update public.snr_proposals set status = 'expired', decided_at = now() where id = p.id;
    return public.sharing_fail('expired');
  end if;
  if p.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  select * into l from public.snr_links where id = p.link_id for update;
  if l.ended_at is not null then return public.sharing_fail('unlinked'); end if;
  if not public.sharing_active_user(p_actor) or not public.sharing_active_user(p.from_user) then
    return public.sharing_fail('unavailable');
  end if;
  if p_mode not in ('all', 'selected') then return public.sharing_fail('bad_request'); end if;
  if p_mode = 'selected' and (p_applied is null or cardinality(p_applied) = 0 or p_merged is null or p_agreed is null) then
    return public.sharing_fail('nothing_selected');
  end if;
  side := public.snr_side(l, p_actor);
  item := case when side = 'a' then l.a_item else l.b_item end;
  if not public.snr_lock_item(l.kind, item, p_actor) then return public.sharing_fail('not_found'); end if;
  v_local := public.snr_local(l.kind, item, p_actor);
  if p_expected is null or public.snr_hash(v_local) <> p_expected then return public.sharing_fail('stale'); end if;

  target := case when p_mode = 'all' then p.proposed else p_merged end;
  st := case when p_mode = 'all' or coalesce(p_complete, false) then 'accepted' else 'partially_accepted' end;
  begin
    if p_mode = 'selected' then perform public.snr_check(l.kind, p_agreed); end if;
    perform public.snr_keep_version(p_actor, l.kind, item, v_local, st, p.id);
    perform public.snr_write(l.kind, item, p_actor, target, l.id, side, p_arm);
  exception when sqlstate 'P0001' then
    return public.sharing_fail('bad_snapshot');
  end;

  v_agreed := public.snr_canon(case when p_mode = 'all' then p.proposed else p_agreed end);
  update public.snr_links set agreed = v_agreed, agreed_hash = public.snr_hash(v_agreed) where id = l.id;
  update public.snr_proposals set status = st, decided_at = now(),
    applied = case when p_mode = 'all' then array['all'] else p_applied end
  where id = p.id;
  perform public.sharing_log(p_actor, 'snr.apply', p_actor, p.from_user, null, null, null,
                             jsonb_build_object('kind', l.kind, 'proposal', p.id, 'status', st,
                                                'changes', case when p_mode = 'all' then null else cardinality(p_applied) end));
  return jsonb_build_object('ok', true, 'status', st, 'item_id', item, 'kind', l.kind);
end;
$$;

create or replace function public.snr_reject(p_actor uuid, p_proposal uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.snr_proposals;
  n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if char_length(n) > 300 then return public.sharing_fail('bad_note'); end if;
  select * into p from public.snr_proposals where id = p_proposal and to_user = p_actor for update;
  if p.id is null then return public.sharing_fail('not_found'); end if;
  if p.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  -- the common version stays as it was: both sides keep their own differences
  update public.snr_proposals set status = 'rejected', decided_at = now(), decision_note = n where id = p.id;
  perform public.sharing_log(p_actor, 'snr.reject', p_actor, p.from_user, null, null, null,
                             jsonb_build_object('proposal', p.id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.snr_withdraw_proposal(p_actor uuid, p_proposal uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.snr_proposals;
begin
  select * into p from public.snr_proposals where id = p_proposal and from_user = p_actor for update;
  if p.id is null then return public.sharing_fail('not_found'); end if;
  if p.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  update public.snr_proposals set status = 'withdrawn', decided_at = now() where id = p.id;
  perform public.sharing_log(p_actor, 'snr.withdraw', p_actor, p.to_user, null, null, null,
                             jsonb_build_object('proposal', p.id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.snr_end_link(p_link uuid, p_by uuid, p_reason text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.snr_links set ended_at = now(), ended_by = p_by, end_reason = p_reason
  where id = p_link and ended_at is null;
  update public.snr_proposals set status = 'cancelled', decided_at = now(), decision_note = p_message
  where link_id = p_link and status = 'pending';
$$;

create or replace function public.snr_unlink(p_actor uuid, p_link uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.snr_links;
begin
  select * into l from public.snr_links where id = p_link and ended_at is null for update;
  if l.id is null or public.snr_side(l, p_actor) is null then return public.sharing_fail('not_found'); end if;
  perform public.snr_end_link(l.id, p_actor, 'unlinked', 'The copies were unlinked.');
  perform public.sharing_log(p_actor, 'snr.unlink', p_actor,
                             case when l.a_user = p_actor then l.b_user else l.a_user end, null, null, null,
                             jsonb_build_object('kind', l.kind, 'link', l.id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.snr_restore(p_actor uuid, p_version uuid, p_expected text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.snr_versions;
  v_local jsonb;
begin
  select * into v from public.snr_versions where id = p_version and owner_id = p_actor;
  if v.id is null then return public.sharing_fail('not_found'); end if;
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if not public.snr_lock_item(v.kind, v.item_id, p_actor) then return public.sharing_fail('not_found'); end if;
  v_local := public.snr_local(v.kind, v.item_id, p_actor);
  if p_expected is null or public.snr_hash(v_local) <> p_expected then return public.sharing_fail('stale'); end if;
  begin
    perform public.snr_keep_version(p_actor, v.kind, v.item_id, v_local, 'before_restore', null);
    perform public.snr_write(v.kind, v.item_id, p_actor, v.snapshot, null, null, false);
  exception when sqlstate 'P0001' then
    return public.sharing_fail('bad_snapshot');
  end;
  perform public.sharing_log(p_actor, 'snr.restore', p_actor, null, null, null, null,
                             jsonb_build_object('kind', v.kind, 'version', v.id, 'from', v.created_at));
  return jsonb_build_object('ok', true, 'kind', v.kind, 'item_id', v.item_id);
end;
$$;

create or replace function public.snr_set_prefs(p_actor uuid, p_receive boolean, p_push_transfers boolean, p_push_proposals boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  insert into public.snr_prefs (owner_id, receive, push_transfers, push_proposals)
  values (p_actor, coalesce(p_receive, true), coalesce(p_push_transfers, false), coalesce(p_push_proposals, false))
  on conflict (owner_id) do update
    set receive = excluded.receive, push_transfers = excluded.push_transfers,
        push_proposals = excluded.push_proposals, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- p_level: 'mute' (no push, no badge), 'block' (they can't send me anything), or null (clear)
create or replace function public.snr_set_block(p_actor uuid, p_other uuid, p_level text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.sharing_active_user(p_actor) or p_other = p_actor then return public.sharing_fail('forbidden'); end if;
  if p_level is null then
    delete from public.snr_blocks where owner_id = p_actor and other_id = p_other;
  elsif p_level in ('mute', 'block') then
    if not exists (select 1 from auth.users u where u.id = p_other) then return public.sharing_fail('not_found'); end if;
    insert into public.snr_blocks (owner_id, other_id, level) values (p_actor, p_other, p_level)
    on conflict (owner_id, other_id) do update set level = excluded.level;
  else
    return public.sharing_fail('bad_request');
  end if;
  perform public.sharing_log(p_actor, 'snr.block', p_actor, p_other, null, null, null,
                             jsonb_build_object('level', p_level));
  return jsonb_build_object('ok', true);
end;
$$;

-- The proposer has seen the decisions on their proposals (clears that part of the badge)
create or replace function public.snr_mark_seen(p_actor uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  update public.snr_proposals set result_seen = true
  where from_user = p_actor and status <> 'pending' and not result_seen;
  select jsonb_build_object('ok', true);
$$;

-- ---------------------------------------------------------------------
-- 6. Deleting an item ends its links; the other copy is never touched
-- ---------------------------------------------------------------------
create or replace function public.snr_item_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
begin
  for l in select id from public.snr_links
           where kind = tg_argv[0] and ended_at is null and (a_item = old.id or b_item = old.id) loop
    perform public.snr_end_link(l.id, null, 'deleted', 'The linked item was deleted.');
  end loop;
  delete from public.snr_versions where kind = tg_argv[0] and item_id = old.id;
  return old;
end;
$$;

drop trigger if exists snr_item_deleted on public.email_people;
create trigger snr_item_deleted after delete on public.email_people
  for each row execute function public.snr_item_deleted('email_person');
drop trigger if exists snr_item_deleted on public.contacts;
create trigger snr_item_deleted after delete on public.contacts
  for each row execute function public.snr_item_deleted('contact');
drop trigger if exists snr_item_deleted on public.places;
create trigger snr_item_deleted after delete on public.places
  for each row execute function public.snr_item_deleted('place');
drop trigger if exists snr_item_deleted on public.hot_locations;
create trigger snr_item_deleted after delete on public.hot_locations
  for each row execute function public.snr_item_deleted('hot_location');
drop trigger if exists snr_item_deleted on public.pages;
create trigger snr_item_deleted after delete on public.pages
  for each row execute function public.snr_item_deleted('page');
drop trigger if exists snr_item_deleted on public.saved_maps;
create trigger snr_item_deleted after delete on public.saved_maps
  for each row execute function public.snr_item_deleted('saved_map');

-- ---------------------------------------------------------------------
-- 7. Read functions for the browser (each scoped to sharing_caller())
-- ---------------------------------------------------------------------

-- Everything the "Send & review" tab shows
create or replace function public.snr_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.sharing_caller();
begin
  if me is null then return null; end if;
  return jsonb_build_object(
    'prefs', coalesce((select jsonb_build_object('receive', p.receive, 'push_transfers', p.push_transfers,
                                                 'push_proposals', p.push_proposals)
                       from public.snr_prefs p where p.owner_id = me),
                      jsonb_build_object('receive', true, 'push_transfers', false, 'push_proposals', false)),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('user_id', b.other_id, 'name', public.sharing_name(b.other_id),
                                                            'level', b.level) order by b.created_at)
                        from public.snr_blocks b where b.owner_id = me), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name) order by x.name)
                        from public.sharing_people() x), '[]'::jsonb),
    'received', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'title', public.snr_title(t.snapshot), 'from_id', t.sender_id,
        'from_name', public.sharing_name(t.sender_id), 'message', t.message,
        'created_at', t.created_at, 'expires_at', t.expires_at,
        'muted', exists (select 1 from public.snr_blocks b where b.owner_id = me and b.other_id = t.sender_id))
        order by t.created_at desc)
      from public.snr_transfers t
      where t.recipient_id = me and t.status = 'pending' and t.expires_at > now()
        and public.sharing_active_user(t.sender_id)
        and not exists (select 1 from public.snr_blocks b where b.owner_id = me and b.other_id = t.sender_id and b.level = 'block')
    ), '[]'::jsonb),
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'link_id', l.id, 'kind', l.kind, 'title', public.snr_title(p.proposed), 'from_id', p.from_user,
        'from_name', public.sharing_name(p.from_user), 'note', p.note,
        'created_at', p.created_at, 'expires_at', p.expires_at,
        'my_item_id', case when l.a_user = me then l.a_item else l.b_item end,
        'my_parent_id', public.snr_parent(l.kind, case when l.a_user = me then l.a_item else l.b_item end),
        'muted', exists (select 1 from public.snr_blocks b where b.owner_id = me and b.other_id = p.from_user))
        order by p.created_at desc)
      from public.snr_proposals p
      join public.snr_links l on l.id = p.link_id and l.ended_at is null
      where p.to_user = me and p.status = 'pending' and p.expires_at > now()
        and public.sharing_active_user(p.from_user)
        and not exists (select 1 from public.snr_blocks b where b.owner_id = me and b.other_id = p.from_user and b.level = 'block')
    ), '[]'::jsonb),
    'sent', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select t.created_at as at, jsonb_build_object(
          'type', 'transfer', 'id', t.id, 'kind', t.kind, 'title', public.snr_title(t.snapshot),
          'to_name', public.sharing_name(t.recipient_id), 'message', t.message,
          'status', case when t.status = 'pending' and t.expires_at <= now() then 'expired' else t.status end,
          'created_at', t.created_at, 'expires_at', t.expires_at, 'decided_at', t.decided_at) as j
        from public.snr_transfers t
        where t.sender_id = me and (t.status = 'pending' or t.created_at > now() - interval '60 days')
        union all
        select p.created_at, jsonb_build_object(
          'type', 'proposal', 'id', p.id, 'kind', l.kind, 'title', public.snr_title(p.proposed),
          'to_name', public.sharing_name(p.to_user), 'message', p.note,
          'status', case when p.status = 'pending' and p.expires_at <= now() then 'expired' else p.status end,
          'decision_note', p.decision_note, 'unseen', p.status <> 'pending' and not p.result_seen,
          'created_at', p.created_at, 'expires_at', p.expires_at, 'decided_at', p.decided_at)
        from public.snr_proposals p join public.snr_links l on l.id = p.link_id
        where p.from_user = me and (p.status = 'pending' or p.created_at > now() - interval '60 days')
      ) x
    ), '[]'::jsonb),
    'links', public.snr_my_links(null)
  );
end;
$$;

-- My linked items (optionally of one kind): the other person, and whether there's something to do
create or replace function public.snr_my_links(p_kind text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.sharing_caller();
  l public.snr_links;
  side text;
  item uuid;
  v_local jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  if me is null then return '[]'::jsonb; end if;
  for l in select * from public.snr_links x
           where x.ended_at is null and me in (x.a_user, x.b_user) and (p_kind is null or x.kind = p_kind)
           order by x.created_at desc limit 200 loop
    side := public.snr_side(l, me);
    item := case when side = 'a' then l.a_item else l.b_item end;
    v_local := public.snr_local(l.kind, item, me);
    continue when v_local is null;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'link_id', l.id, 'kind', l.kind, 'item_id', item, 'parent_id', public.snr_parent(l.kind, item),
      'title', public.snr_title(v_local),
      'peer_id', case when side = 'a' then l.b_user else l.a_user end,
      'peer_name', public.sharing_name(case when side = 'a' then l.b_user else l.a_user end),
      'peer_active', public.sharing_active_user(case when side = 'a' then l.b_user else l.a_user end),
      'i_sent_it', side = 'a', 'created_at', l.created_at,
      'changed', public.snr_hash(public.snr_keyed(l.id, side, v_local, false)) <> l.agreed_hash,
      'waiting', (select count(*) from public.snr_proposals p where p.link_id = l.id and p.to_user = me
                  and p.status = 'pending' and p.expires_at > now()),
      'outgoing', (select count(*) from public.snr_proposals p where p.link_id = l.id and p.from_user = me
                   and p.status = 'pending' and p.expires_at > now())
    ));
  end loop;
  return v_out;
end;
$$;

-- A transfer's content, for its preview (recipient or sender only)
create or replace function public.snr_transfer(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id, 'kind', t.kind, 'snapshot', t.snapshot, 'message', t.message,
    'incoming', t.recipient_id = public.sharing_caller(),
    'from_name', public.sharing_name(t.sender_id), 'to_name', public.sharing_name(t.recipient_id),
    'status', case when t.status = 'pending' and t.expires_at <= now() then 'expired' else t.status end,
    'created_at', t.created_at, 'expires_at', t.expires_at,
    'new_item_id', case when t.recipient_id = public.sharing_caller() then t.new_item_id end,
    'new_parent_id', case when t.recipient_id = public.sharing_caller() then public.snr_parent(t.kind, t.new_item_id) end,
    'paused', not (public.sharing_active_user(t.sender_id) and public.sharing_active_user(t.recipient_id)))
  from public.snr_transfers t
  where t.id = p_id and public.sharing_caller() in (t.sender_id, t.recipient_id);
$$;

create or replace function public.snr_review(p_proposal uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select public.snr_review_for(public.sharing_caller(), p_proposal); $$;

-- "Send my changes": the last common version and mine now, to show what would be sent
create or replace function public.snr_my_changes(p_link uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.sharing_caller();
  l public.snr_links;
  side text;
begin
  select * into l from public.snr_links where id = p_link and ended_at is null;
  side := public.snr_side(l, me);
  if me is null or l.id is null or side is null then return null; end if;
  return jsonb_build_object(
    'link_id', l.id, 'kind', l.kind,
    'peer_name', public.sharing_name(case when side = 'a' then l.b_user else l.a_user end),
    'agreed', l.agreed,
    'mine', public.snr_keyed(l.id, side, public.snr_local(l.kind, case when side = 'a' then l.a_item else l.b_item end, me), false),
    'outgoing', exists (select 1 from public.snr_proposals p where p.link_id = l.id and p.from_user = me
                        and p.status = 'pending' and p.expires_at > now()));
end;
$$;

-- Versions of one of my items, newest first, and the item's current hash (for Restore)
create or replace function public.snr_history(p_kind text, p_item uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.sharing_caller();
  v_local jsonb;
begin
  if me is null then return null; end if;
  v_local := public.snr_local(p_kind, p_item, me);
  if v_local is null then return null; end if;
  return jsonb_build_object(
    'current', v_local, 'current_hash', public.snr_hash(v_local),
    'versions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'reason', v.reason, 'created_at', v.created_at, 'snapshot', v.snapshot,
        'from_name', (select public.sharing_name(p.from_user) from public.snr_proposals p where p.id = v.proposal_id))
        order by v.created_at desc)
      from public.snr_versions v where v.owner_id = me and v.kind = p_kind and v.item_id = p_item), '[]'::jsonb));
end;
$$;

-- Which of my items of one kind have history (item id -> number of versions)
create or replace function public.snr_history_items(p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.item_id, x.n), '{}'::jsonb)
  from (select v.item_id, count(*) as n from public.snr_versions v
        where v.owner_id = public.sharing_caller() and v.kind = p_kind group by v.item_id) x;
$$;

-- Badge: things waiting for me (muted people don't count) and answers I haven't seen
create or replace function public.snr_badge()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select public.sharing_caller() as uid)
  select case when (select uid from me) is null then 0 else (
    (select count(*) from public.snr_transfers t, me
     where t.recipient_id = me.uid and t.status = 'pending' and t.expires_at > now()
       and public.sharing_active_user(t.sender_id)
       and not exists (select 1 from public.snr_blocks b where b.owner_id = me.uid and b.other_id = t.sender_id))
  + (select count(*) from public.snr_proposals p join public.snr_links l on l.id = p.link_id and l.ended_at is null, me
     where p.to_user = me.uid and p.status = 'pending' and p.expires_at > now()
       and public.sharing_active_user(p.from_user)
       and not exists (select 1 from public.snr_blocks b where b.owner_id = me.uid and b.other_id = p.from_user))
  + (select count(*) from public.snr_proposals p, me
     where p.from_user = me.uid and p.status in ('accepted', 'partially_accepted', 'rejected') and not p.result_seen)
  )::int end;
$$;

-- ---------------------------------------------------------------------
-- 8. Who may call what
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.snr_overview()',
    'public.snr_my_links(text)',
    'public.snr_transfer(uuid)',
    'public.snr_review(uuid)',
    'public.snr_my_changes(uuid)',
    'public.snr_history(text, uuid)',
    'public.snr_history_items(text)',
    'public.snr_badge()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;

  foreach f in array array[
    'public.snr_root_table(text)',
    'public.snr_local(text, uuid, uuid)',
    'public.snr_parent(text, uuid)',
    'public.snr_hash(jsonb)',
    'public.snr_title(jsonb)',
    'public.snr_canon(jsonb)',
    'public.snr_keyed(uuid, text, jsonb, boolean)',
    'public.snr_bad(text)',
    'public.snr_t(jsonb, text, int, boolean)',
    'public.snr_num(jsonb, text, float8, float8)',
    'public.snr_ts(jsonb, text)',
    'public.snr_url(jsonb, text)',
    'public.snr_children(jsonb, text, int)',
    'public.snr_check(text, jsonb)',
    'public.snr_own_row(uuid, text, text, text)',
    'public.snr_pair(uuid, text, text, text, text)',
    'public.snr_write(text, uuid, uuid, jsonb, uuid, text, boolean)',
    'public.snr_new_item(text, uuid, jsonb, uuid)',
    'public.snr_lock_item(text, uuid, uuid)',
    'public.snr_keep_version(uuid, text, uuid, jsonb, text, uuid)',
    'public.snr_connected(uuid, uuid)',
    'public.snr_can_reach(uuid, uuid)',
    'public.snr_wants_push(uuid, uuid, text)',
    'public.snr_expire(uuid)',
    'public.snr_side(public.snr_links, uuid)',
    'public.snr_send(uuid, uuid, text, uuid, text)',
    'public.snr_answer_transfer(uuid, uuid, boolean, uuid, boolean)',
    'public.snr_withdraw_transfer(uuid, uuid)',
    'public.snr_propose(uuid, uuid, text)',
    'public.snr_review_for(uuid, uuid)',
    'public.snr_apply(uuid, uuid, text, text, text[], jsonb, jsonb, boolean, boolean)',
    'public.snr_reject(uuid, uuid, text)',
    'public.snr_withdraw_proposal(uuid, uuid)',
    'public.snr_end_link(uuid, uuid, text, text)',
    'public.snr_unlink(uuid, uuid)',
    'public.snr_restore(uuid, uuid, text)',
    'public.snr_set_prefs(uuid, boolean, boolean, boolean)',
    'public.snr_set_block(uuid, uuid, text)',
    'public.snr_mark_seen(uuid)',
    'public.snr_item_deleted()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
