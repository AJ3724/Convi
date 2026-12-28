-- =====================================================================
-- Send & review: whole folders and notes books
-- Run in the Supabase SQL editor AFTER 20270103090000_send_and_review.sql.
-- Additive: that migration is not changed. Safe to run more than once.
--
-- New kinds:
-- - folder: a regular folder with its places. The single-locations list and a
--   district folder (all my places in one district) are folders too: each gets a
--   stable id of its own in snr_scopes, so they can be sent, linked and kept in
--   history like a regular folder. The recipient always gets a regular folder.
-- - book: a notes book with its pages and their notes (bubbles, with task, link
--   and reminder details). Each note carries the link key of its page ("page").
-- Children (places, pages, notes) are paired one to one through snr_keys when a
-- copy is accepted, so a renamed place is "changed", never "removed + added".
-- Everything here replaces functions of the first migration with versions that
-- know the new kinds; the existing kinds behave exactly as before.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------
do $$
declare
  need text[] := array['folders.user_id', 'folders.name', 'folders.color', 'folders.position',
                       'books.user_id', 'books.title', 'books.color', 'books.position'];
  missing text[] := '{}';
  x text;
begin
  if to_regprocedure('public.snr_local(text, uuid, uuid)') is null then
    raise exception 'Run supabase/migrations/20270103090000_send_and_review.sql first.';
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
alter table public.snr_links drop constraint if exists snr_links_kind_check;
alter table public.snr_links add constraint snr_links_kind_check
  check (kind in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map', 'folder', 'book'));
alter table public.snr_transfers drop constraint if exists snr_transfers_kind_check;
alter table public.snr_transfers add constraint snr_transfers_kind_check
  check (kind in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map', 'folder', 'book'));

-- A stable id for a list that has no row of its own: 'single' (my places without a
-- folder) or 'district:<name>' (my places in that district, whatever their folder)
create table if not exists public.snr_scopes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope = 'single' or (scope like 'district:%' and char_length(scope) between 10 and 89)),
  created_at timestamptz not null default now(),
  unique (owner_id, scope)
);
alter table public.snr_scopes enable row level security;
revoke all on public.snr_scopes from anon, authenticated;
drop policy if exists snr_participants on public.snr_scopes;
create policy snr_participants on public.snr_scopes for select to authenticated
  using (owner_id = (select public.sharing_caller()));

-- ---------------------------------------------------------------------
-- 2. Snapshots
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
    when 'folder' then 'folders'
    when 'book' then 'books'
  end;
$$;

create or replace function public.snr_scope_of(p_item uuid, p_owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select s.scope from public.snr_scopes s where s.id = p_item and s.owner_id = p_owner; $$;

create or replace function public.snr_scope_label(p_scope text)
returns text
language sql
immutable
set search_path = ''
as $$ select case when p_scope = 'single' then 'Single locations' else substr(p_scope, 10) end; $$;

-- Is this place part of the list p_scope stands for?
create or replace function public.snr_in_scope(p public.places, p_scope text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when p_scope = 'single' then p.folder_id is null
              else p.district is not distinct from substr(p_scope, 10) end;
$$;

-- The whitelisted fields of a place (the same as a single place's snapshot)
create or replace function public.snr_place_json(p public.places)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('name', p.name, 'destination', p.destination, 'description', p.description,
    'map_url', p.map_url, 'phone', p.phone, 'latitude', p.latitude, 'longitude', p.longitude,
    'district', p.district, 'cadaster', p.cadaster, 'city', p.city);
$$;

-- The whitelisted fields of a note (reminders: text and time only, never delivery state)
create or replace function public.snr_bubble_json(b public.bubbles)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'type', b.type, 'content', b.content, 'position', b.position,
    'done', case when b.type = 'task' then (select t.is_done from public.task_details t where t.bubble_id = b.id limit 1) end,
    'due_at', case when b.type = 'task' then (select t.due_at from public.task_details t where t.bubble_id = b.id limit 1) end,
    'url', case when b.type = 'link' then (select l.url from public.link_details l where l.bubble_id = b.id limit 1) end,
    'link_title', case when b.type = 'link' then (select l.title from public.link_details l where l.bubble_id = b.id limit 1) end,
    'favicon_url', case when b.type = 'link' then (select l.favicon_url from public.link_details l where l.bubble_id = b.id limit 1) end,
    'description', case when b.type = 'link' then (select l.description from public.link_details l where l.bubble_id = b.id limit 1) end,
    'remind_at', case when b.type = 'reminder' then (select r.remind_at from public.reminder_details r where r.bubble_id = b.id limit 1) end);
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
  v_scope text;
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
    select jsonb_build_object('v', 1, 'kind', p_kind, 'fields', public.snr_place_json(p), 'children', '{}'::jsonb)
    into r from public.places p where p.id = p_item and p.user_id = p_owner;
  elsif p_kind = 'hot_location' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('name', h.name, 'description', h.description, 'city', h.city,
        'latitude', h.latitude, 'longitude', h.longitude, 'accuracy_m', h.accuracy_m),
      'children', '{}'::jsonb)
    into r from public.hot_locations h where h.id = p_item and h.user_id = p_owner;
  elsif p_kind = 'page' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('title', pg.title),
      'children', jsonb_build_object('bubbles', coalesce((
        select jsonb_agg(jsonb_build_object('k', b.id::text) || public.snr_bubble_json(b) order by b.id::text)
        from public.bubbles b where b.page_id = pg.id and b.user_id = p_owner), '[]'::jsonb)))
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
  elsif p_kind = 'folder' then
    v_scope := public.snr_scope_of(p_item, p_owner);
    if v_scope is null then
      select jsonb_build_object('v', 1, 'kind', p_kind,
        'fields', jsonb_build_object('name', f.name),
        'children', jsonb_build_object('places', coalesce((
          select jsonb_agg(jsonb_build_object('k', p.id::text) || public.snr_place_json(p) order by p.id::text)
          from public.places p where p.folder_id = f.id and p.user_id = p_owner), '[]'::jsonb)))
      into r from public.folders f where f.id = p_item and f.user_id = p_owner;
    else
      r := jsonb_build_object('v', 1, 'kind', p_kind,
        'fields', jsonb_build_object('name', public.snr_scope_label(v_scope)),
        'children', jsonb_build_object('places', coalesce((
          select jsonb_agg(jsonb_build_object('k', p.id::text) || public.snr_place_json(p) order by p.id::text)
          from public.places p where p.user_id = p_owner and public.snr_in_scope(p, v_scope)), '[]'::jsonb)));
    end if;
  elsif p_kind = 'book' then
    select jsonb_build_object('v', 1, 'kind', p_kind,
      'fields', jsonb_build_object('title', bk.title),
      'children', jsonb_build_object(
        'pages', coalesce((
          select jsonb_agg(jsonb_build_object('k', pg.id::text, 'title', pg.title, 'position', pg.position) order by pg.id::text)
          from public.pages pg where pg.book_id = bk.id and pg.user_id = p_owner), '[]'::jsonb),
        'bubbles', coalesce((
          select jsonb_agg(jsonb_build_object('k', b.id::text, 'page', b.page_id::text) || public.snr_bubble_json(b)
                           order by b.id::text)
          from public.bubbles b join public.pages pg on pg.id = b.page_id
          where pg.book_id = bk.id and pg.user_id = p_owner and b.user_id = p_owner), '[]'::jsonb)))
    into r from public.books bk where bk.id = p_item and bk.user_id = p_owner;
  end if;
  return r;
end;
$$;

-- An own version, translated to link keys (children sorted by key).
-- p_create: give unpaired rows a new key; otherwise they get "mine:<own id>" (only ever shown to the owner).
-- A note's "page" (my page id) becomes that page's key, so pages are read first.
create or replace function public.snr_keyed(p_link uuid, p_side text, p_local jsonb, p_create boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_map jsonb := '{}'::jsonb; -- my page id -> page key
  v_coll text;
  v_arr jsonb;
  v_el jsonb;
  v_key text;
  v_res jsonb;
begin
  if p_local is null then return null; end if;
  for v_coll, v_arr in
    select c.key, c.value from jsonb_each(coalesce(p_local -> 'children', '{}'::jsonb)) c
    order by (c.key = 'pages') desc, c.key
  loop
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
      if v_coll = 'pages' then v_map := v_map || jsonb_build_object(v_el ->> 'k', v_key); end if;
      v_el := v_el || jsonb_build_object('k', v_key);
      if v_coll = 'bubbles' and jsonb_typeof(v_el -> 'page') = 'string' then
        v_el := v_el || jsonb_build_object('page', coalesce(v_map ->> (v_el ->> 'page'), 'mine:' || (v_el ->> 'page')));
      end if;
      v_res := v_res || jsonb_build_array(v_el);
    end loop;
    v_out := v_out || jsonb_build_object(v_coll,
      (select coalesce(jsonb_agg(e order by e ->> 'k'), '[]'::jsonb) from jsonb_array_elements(v_res) e));
  end loop;
  return jsonb_set(p_local, '{children}', v_out);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Validation
-- ---------------------------------------------------------------------
create or replace function public.snr_check_place(f jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(f) <> 'object' then perform public.snr_bad('place'); end if;
  perform public.snr_t(f, 'name', 200, true), public.snr_t(f, 'destination', 500),
          public.snr_t(f, 'description', 5000), public.snr_url(f, 'map_url'), public.snr_t(f, 'phone', 40),
          public.snr_num(f, 'latitude', -90, 90), public.snr_num(f, 'longitude', -180, 180),
          public.snr_t(f, 'district', 80), public.snr_t(f, 'cadaster', 80), public.snr_t(f, 'city', 80);
  -- phone numbers are normalized by the server before an apply (lib/snr/validate.ts)
end;
$$;

create or replace function public.snr_check_bubble(el jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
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
  pages text[] := '{}';
  v text;
  max_bytes int := case when p_kind in ('folder', 'book') then 2097152 else 262144 end;
begin
  if jsonb_typeof(p_snap) <> 'object' or jsonb_typeof(f) <> 'object' or (p_snap ->> 'kind') is distinct from p_kind then
    perform public.snr_bad('shape');
  end if;
  if octet_length(p_snap::text) > max_bytes then
    perform public.snr_bad('too large');
  end if;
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
      perform public.snr_check_bubble(el);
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
  elsif p_kind = 'folder' then
    perform public.snr_t(f, 'name', 120, true);
    for el in select * from public.snr_children(p_snap, 'places', 1000) loop
      if el ->> 'k' = any (seen) then perform public.snr_bad('places'); end if;
      seen := seen || (el ->> 'k');
      perform public.snr_check_place(el);
    end loop;
  elsif p_kind = 'book' then
    perform public.snr_t(f, 'title', 200, true);
    for el in select * from public.snr_children(p_snap, 'pages', 300) loop
      if el ->> 'k' = any (pages) then perform public.snr_bad('pages'); end if;
      pages := pages || (el ->> 'k');
      perform public.snr_t(el, 'title', 200), public.snr_num(el, 'position', 0, 100000);
    end loop;
    for el in select * from public.snr_children(p_snap, 'bubbles', 5000) loop
      if el ->> 'k' = any (seen) then perform public.snr_bad('bubbles'); end if;
      seen := seen || (el ->> 'k');
      -- every note is on one of the book's pages
      if jsonb_typeof(el -> 'page') <> 'string' or not ((el ->> 'page') = any (pages)) then
        perform public.snr_bad('page');
      end if;
      perform public.snr_check_bubble(el);
    end loop;
  else
    perform public.snr_bad('kind');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Writing
-- ---------------------------------------------------------------------

-- After a history restore re-creates a deleted child, its link keys point at the new row
create or replace function public.snr_repair(p_owner uuid, p_coll text, p_old text, p_new text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.snr_keys k set a_row = p_new from public.snr_links l
  where l.id = k.link_id and l.a_user = p_owner and k.coll = p_coll and k.a_row = p_old;
  update public.snr_keys k set b_row = p_new from public.snr_links l
  where l.id = k.link_id and l.b_user = p_owner and k.coll = p_coll and k.b_row = p_old;
$$;

-- A new child row was written for snapshot key p_k: pair it (link) or repair its keys (restore)
create or replace function public.snr_inserted(
  p_link uuid, p_side text, p_owner uuid, p_coll text, p_k text, p_old text, p_new text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_link is not null then
    perform public.snr_pair(p_link, p_side, p_coll, p_k, p_new);
  elsif p_old is not null and p_old <> p_new then
    perform public.snr_repair(p_owner, p_coll, p_old, p_new);
  end if;
end;
$$;

-- The details of one note (task / link / reminder). The reminder's delivery state is the
-- owner's: kept when the time didn't change; new or moved reminders are armed only with p_arm.
create or replace function public.snr_write_details(p_bubble uuid, el jsonb, p_arm boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_at timestamptz;
  old_sent boolean;
  new_at timestamptz;
begin
  select rd.remind_at, rd.is_sent into old_at, old_sent from public.reminder_details rd where rd.bubble_id = p_bubble;
  delete from public.task_details where bubble_id = p_bubble;
  delete from public.link_details where bubble_id = p_bubble;
  delete from public.reminder_details where bubble_id = p_bubble;
  if el ->> 'type' = 'task' then
    insert into public.task_details (bubble_id, is_done, due_at)
    values (p_bubble, coalesce((el ->> 'done')::boolean, false), public.snr_ts(el, 'due_at'));
  elsif el ->> 'type' = 'link' then
    insert into public.link_details (bubble_id, url, title, favicon_url, description)
    values (p_bubble, public.snr_url(el, 'url'), public.snr_t(el, 'link_title', 300),
            public.snr_url(el, 'favicon_url'), public.snr_t(el, 'description', 5000));
  elsif el ->> 'type' = 'reminder' then
    new_at := public.snr_ts(el, 'remind_at');
    insert into public.reminder_details (bubble_id, remind_at, is_sent)
    values (p_bubble, new_at,
            case when old_at is not null and old_at = new_at then old_sent
                 else not (coalesce(p_arm, false) and new_at > now()) end);
  end if;
end;
$$;

-- Writes a version onto the owner's existing item: whitelisted fields, and the child rows
-- matched by key (update), added (insert) or dropped (delete). Validates first.
-- p_link null: a history restore (k is the owner's own row id; deleted rows come back).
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
  kept_pages uuid[] := '{}';
  kept_t text[] := '{}';
  v_stops jsonb := '[]'::jsonb;
  cur_stops jsonb;
  old_stop jsonb;
  v_scope text;
  v_pages jsonb := '{}'::jsonb; -- page key -> my page id
  pg uuid;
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
        perform public.snr_inserted(p_link, p_side, p_owner, 'addresses', el ->> 'k', r, rid::text);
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
        perform public.snr_inserted(p_link, p_side, p_owner, 'phones', el ->> 'k', r, rid::text);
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
        perform public.snr_inserted(p_link, p_side, p_owner, 'emails', el ->> 'k', r, rid::text);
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
        perform public.snr_inserted(p_link, p_side, p_owner, 'bubbles', el ->> 'k', r, rid::text);
      end if;
      kept := kept || rid;
      perform public.snr_write_details(rid, el, p_arm);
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
        -- a restored stop keeps its old id (so its link keys still match)
        if p_link is not null or r is null or r = any (kept_t) then r := gen_random_uuid()::text; end if;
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

  elsif p_kind = 'folder' then
    v_scope := public.snr_scope_of(p_item, p_owner);
    -- the single-locations list and district folders have a fixed name
    if v_scope is null then
      update public.folders set name = public.snr_t(f, 'name', 120, true) where id = p_item and user_id = p_owner;
    end if;
    for el in select * from public.snr_children(p_snap, 'places', 1000) loop
      -- a place in a district folder stays in that district
      if v_scope like 'district:%' then el := el || jsonb_build_object('district', substr(v_scope, 10)); end if;
      r := public.snr_own_row(p_link, p_side, 'places', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.places x set name = public.snr_t(el, 'name', 200, true),
          destination = public.snr_t(el, 'destination', 500), description = public.snr_t(el, 'description', 5000),
          map_url = public.snr_url(el, 'map_url'), phone = public.snr_t(el, 'phone', 40),
          latitude = public.snr_num(el, 'latitude', -90, 90), longitude = public.snr_num(el, 'longitude', -180, 180),
          district = public.snr_t(el, 'district', 80), cadaster = public.snr_t(el, 'cadaster', 80),
          city = public.snr_t(el, 'city', 80)
        where x.id = r::uuid and x.user_id = p_owner
          and (case when v_scope is null then x.folder_id = p_item else public.snr_in_scope(x, v_scope) end)
        returning x.id into rid;
      end if;
      if rid is null then
        insert into public.places (user_id, folder_id, name, destination, description, map_url, phone,
                                   latitude, longitude, district, cadaster, city)
        values (p_owner, case when v_scope is null then p_item end, public.snr_t(el, 'name', 200, true),
                public.snr_t(el, 'destination', 500), public.snr_t(el, 'description', 5000),
                public.snr_url(el, 'map_url'), public.snr_t(el, 'phone', 40),
                public.snr_num(el, 'latitude', -90, 90), public.snr_num(el, 'longitude', -180, 180),
                public.snr_t(el, 'district', 80), public.snr_t(el, 'cadaster', 80), public.snr_t(el, 'city', 80))
        returning id into rid;
        perform public.snr_inserted(p_link, p_side, p_owner, 'places', el ->> 'k', r, rid::text);
      end if;
      kept := kept || rid;
    end loop;
    delete from public.places x
    where x.user_id = p_owner and not (x.id = any (kept))
      and (case when v_scope is null then x.folder_id = p_item else public.snr_in_scope(x, v_scope) end);

  elsif p_kind = 'book' then
    update public.books set title = public.snr_t(f, 'title', 200, true) where id = p_item and user_id = p_owner;
    -- pages first (new ones are needed by their notes), then notes, then what was dropped
    for el in select * from public.snr_children(p_snap, 'pages', 300) loop
      r := public.snr_own_row(p_link, p_side, 'pages', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.pages set title = coalesce(public.snr_t(el, 'title', 200), 'Untitled'),
          position = coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int
        where id = r::uuid and book_id = p_item and user_id = p_owner returning id into rid;
      end if;
      if rid is null then
        insert into public.pages (user_id, book_id, title, position)
        values (p_owner, p_item, coalesce(public.snr_t(el, 'title', 200), 'Untitled'),
                coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int)
        returning id into rid;
        perform public.snr_inserted(p_link, p_side, p_owner, 'pages', el ->> 'k', r, rid::text);
      end if;
      kept_pages := kept_pages || rid;
      v_pages := v_pages || jsonb_build_object(el ->> 'k', rid::text);
    end loop;
    for el in select * from public.snr_children(p_snap, 'bubbles', 5000) loop
      pg := (v_pages ->> (el ->> 'page'))::uuid;
      if pg is null then perform public.snr_bad('page'); end if;
      r := public.snr_own_row(p_link, p_side, 'bubbles', el ->> 'k');
      rid := null;
      if r ~* '^[0-9a-f-]{36}$' then
        update public.bubbles x set type = el ->> 'type', content = public.snr_t(el, 'content', 10000, true),
          position = coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int, page_id = pg
        where x.id = r::uuid and x.user_id = p_owner
          and x.page_id in (select y.id from public.pages y where y.book_id = p_item and y.user_id = p_owner)
        returning x.id into rid;
      end if;
      if rid is null then
        insert into public.bubbles (user_id, page_id, type, content, position)
        values (p_owner, pg, el ->> 'type', public.snr_t(el, 'content', 10000, true),
                coalesce(public.snr_num(el, 'position', 0, 100000), 0)::int)
        returning id into rid;
        perform public.snr_inserted(p_link, p_side, p_owner, 'bubbles', el ->> 'k', r, rid::text);
      end if;
      kept := kept || rid;
      perform public.snr_write_details(rid, el, p_arm);
    end loop;
    delete from public.bubbles x
    where x.user_id = p_owner and not (x.id = any (kept))
      and x.page_id in (select y.id from public.pages y where y.book_id = p_item and y.user_id = p_owner);
    delete from public.pages where book_id = p_item and user_id = p_owner and not (id = any (kept_pages));
  end if;
end;
$$;

-- A new, empty item of p_kind owned by p_owner, ready for snr_write. p_parent: folder (place)
-- or book (page) of the owner; null = single location / a "Received" book. A folder or a
-- book is always new and top-level.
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
  elsif p_kind = 'folder' then
    insert into public.folders (user_id, name, color, position)
    values (p_owner, public.snr_t(f, 'name', 120, true), '#6366f1',
            coalesce((select max(x.position) + 1 from public.folders x where x.user_id = p_owner), 0))
    returning folders.id into v_id;
  elsif p_kind = 'book' then
    insert into public.books (user_id, title, color, position)
    values (p_owner, public.snr_t(f, 'title', 200, true), '#6366f1',
            coalesce((select max(x.position) + 1 from public.books x where x.user_id = p_owner), 0))
    returning books.id into v_id;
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
  if p_kind = 'folder' and public.snr_scope_of(p_item, p_owner) is not null then
    select true into found_it from public.snr_scopes where id = p_item and owner_id = p_owner for update;
    return coalesce(found_it, false);
  end if;
  execute format('select true from public.%I where id = $1 and user_id = $2 for update', public.snr_root_table(p_kind))
    into found_it using p_item, p_owner;
  return coalesce(found_it, false);
end;
$$;

-- The id of my single-locations list or one of my district folders (made once, then reused)
create or replace function public.snr_scope_id(p_actor uuid, p_scope text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_actor is null or not public.sharing_active_user(p_actor) then return null; end if;
  if p_scope is null or not (p_scope = 'single' or (p_scope like 'district:%' and char_length(p_scope) between 10 and 89)) then
    return null;
  end if;
  insert into public.snr_scopes (owner_id, scope) values (p_actor, p_scope) on conflict (owner_id, scope) do nothing;
  select s.id into v_id from public.snr_scopes s where s.owner_id = p_actor and s.scope = p_scope;
  return v_id;
end;
$$;

-- Which places a sent or accepted version brings in (for the shared cadaster list)
create or replace function public.snr_cadasters(p_snap jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('district', x ->> 'district', 'cadaster', x ->> 'cadaster')), '[]'::jsonb)
  from (
    select p_snap -> 'fields' as x where p_snap ->> 'kind' = 'place'
    union all
    select e from jsonb_array_elements(case when p_snap ->> 'kind' = 'folder'
                                            then coalesce(p_snap -> 'children' -> 'places', '[]'::jsonb)
                                            else '[]'::jsonb end) e
  ) s
  where nullif(btrim(x ->> 'district'), '') is not null and nullif(btrim(x ->> 'cadaster'), '') is not null;
$$;

-- ---------------------------------------------------------------------
-- 5. Actions that know the new kinds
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
  v_map jsonb := '{}'::jsonb; -- my page id -> new key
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
  if p_kind is null or p_kind not in ('email_person', 'contact', 'place', 'hot_location', 'page', 'saved_map', 'folder', 'book') then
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
  for v_coll, arr in
    select c.key, c.value from jsonb_each(v_local -> 'children') c order by (c.key = 'pages') desc, c.key
  loop
    outr := '[]'::jsonb;
    for el in select * from jsonb_array_elements(arr) loop
      k := gen_random_uuid()::text;
      v_rows := jsonb_set(v_rows, array[v_coll], coalesce(v_rows -> v_coll, '{}'::jsonb) || jsonb_build_object(k, el ->> 'k'));
      if v_coll = 'pages' then v_map := v_map || jsonb_build_object(el ->> 'k', k); end if;
      el := el || jsonb_build_object('k', k);
      if v_coll = 'bubbles' and jsonb_typeof(el -> 'page') = 'string' then
        el := el || jsonb_build_object('page', v_map ->> (el ->> 'page'));
      end if;
      outr := outr || jsonb_build_array(el);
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

-- Accept (creates the recipient's own copy and the link, with every child paired) or decline.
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
    new_id := public.snr_new_item(t.kind, p_actor, t.snapshot,
                                  case when t.kind in ('place', 'page') then p_parent end);
    -- the sender's item may have been deleted since: then it's a plain copy, without a link
    sender_has := public.snr_local(t.kind, t.item_id, t.sender_id) is not null
      and not exists (select 1 from public.snr_links l where l.ended_at is null and l.kind = t.kind
                      and l.a_item = t.item_id and l.b_user = p_actor);
    if sender_has then
      insert into public.snr_links (kind, a_user, a_item, b_user, b_item, agreed, agreed_hash)
      values (t.kind, t.sender_id, t.item_id, p_actor, new_id, t.snapshot, public.snr_hash(t.snapshot))
      returning id into lid;
      -- every copied child is paired with its origin (place <-> place, page <-> page, note <-> note)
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
                            'district', case when t.kind = 'place' then t.snapshot -> 'fields' ->> 'district' end,
                            'cadasters', public.snr_cadasters(t.snapshot));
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
    'item_id', item, 'parent_id', public.snr_parent(l.kind, item),
    'scope', case when item is not null then public.snr_scope_of(item, p_actor) end,
    'current', v_cur,
    'current_hash', case when v_local is not null then public.snr_hash(v_local) end,
    'conflict', v_cur is not null and public.snr_hash(v_cur) <> p.base_hash,
    'paused', not public.sharing_active_user(p.from_user)
  );
end;
$$;

-- Deleting a folder or a book ends its links too (the other copy is never touched)
drop trigger if exists snr_item_deleted on public.folders;
create trigger snr_item_deleted after delete on public.folders
  for each row execute function public.snr_item_deleted('folder');
drop trigger if exists snr_item_deleted on public.books;
create trigger snr_item_deleted after delete on public.books
  for each row execute function public.snr_item_deleted('book');

-- ---------------------------------------------------------------------
-- 6. Read functions for the browser (each scoped to sharing_caller())
-- ---------------------------------------------------------------------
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
        'my_scope', public.snr_scope_of(case when l.a_user = me then l.a_item else l.b_item end, me),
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
      'scope', public.snr_scope_of(item, me),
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

-- The ids of my single-locations list and district folders that were ever sent ({scope: id})
create or replace function public.snr_my_scopes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(s.scope, s.id), '{}'::jsonb)
  from public.snr_scopes s where s.owner_id = public.sharing_caller();
$$;

-- ---------------------------------------------------------------------
-- 7. Who may call what
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.snr_overview()',
    'public.snr_my_links(text)',
    'public.snr_my_scopes()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;

  foreach f in array array[
    'public.snr_root_table(text)',
    'public.snr_scope_of(uuid, uuid)',
    'public.snr_scope_label(text)',
    'public.snr_in_scope(public.places, text)',
    'public.snr_place_json(public.places)',
    'public.snr_bubble_json(public.bubbles)',
    'public.snr_local(text, uuid, uuid)',
    'public.snr_keyed(uuid, text, jsonb, boolean)',
    'public.snr_check_place(jsonb)',
    'public.snr_check_bubble(jsonb)',
    'public.snr_check(text, jsonb)',
    'public.snr_repair(uuid, text, text, text)',
    'public.snr_inserted(uuid, text, uuid, text, text, text, text)',
    'public.snr_write_details(uuid, jsonb, boolean)',
    'public.snr_write(text, uuid, uuid, jsonb, uuid, text, boolean)',
    'public.snr_new_item(text, uuid, jsonb, uuid)',
    'public.snr_lock_item(text, uuid, uuid)',
    'public.snr_scope_id(uuid, text)',
    'public.snr_cadasters(jsonb)',
    'public.snr_send(uuid, uuid, text, uuid, text)',
    'public.snr_answer_transfer(uuid, uuid, boolean, uuid, boolean)',
    'public.snr_review_for(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
