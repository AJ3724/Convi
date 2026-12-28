-- =====================================================================
-- Live screen access (replaces item-level sharing)
-- Run in the Supabase SQL editor AFTER 20261230090000_groups_and_sharing.sql
-- (20261231090000_sharing_member_access.sql is optional: this file removes what it added).
-- Safe to run more than once.
--
-- Design (see README "Sharing"):
-- - Each person decides, per section, who may look at their own screens:
--   folders, maps, emails, hot_locations, notes, contacts. Everything is OFF by default.
-- - A section_grants row (owner -> grantee, section, through a group or a direct
--   connection) is the one source of truth for "may read". The read policies below
--   only ever look at it. There are NO write policies: a viewer can never change
--   anything of the owner's, whatever they send to the API.
-- - access_settings holds each owner's choices per group / per connection
--   (mode, sections, "apply to people who join later", "let them copy").
-- - Old item shares are switched off (revoked); their policies and functions go.
-- - The browser has no rights on the sharing tables. Reads go through security
--   definer functions scoped to the caller; writes go through server code with the
--   service key, which calls the service-role-only functions here.
-- - Never readable by anyone else: push subscriptions, reminder delivery details,
--   profiles/roles, admin data, the audit log, invitations and grants.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.groups') is null or to_regprocedure('public.sharing_caller()') is null then
    raise exception 'Run supabase/migrations/20261230090000_groups_and_sharing.sql first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Remove item-level sharing
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['places', 'folders', 'books', 'pages', 'bubbles', 'task_details', 'link_details',
                           'reminder_details', 'saved_maps', 'hot_locations', 'contacts', 'contact_phones',
                           'contact_emails', 'email_people', 'email_addresses', 'custom_cadasters'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists convi_shared_read on public.%I', t);
      execute format('drop policy if exists convi_shared_insert on public.%I', t);
      execute format('drop policy if exists convi_shared_update on public.%I', t);
      execute format('drop policy if exists convi_shared_delete on public.%I', t);
    end if;
  end loop;
end;
$$;

-- Every old item share is now off (rows kept for history)
update public.share_grants set revoked_at = now() where revoked_at is null;

drop trigger if exists convi_drop_shares on public.books;
drop trigger if exists convi_drop_shares on public.folders;
drop trigger if exists convi_drop_shares on public.saved_maps;
drop function if exists public.convi_drop_shares();

drop function if exists public.group_shares(uuid);
drop function if exists public.sharing_set_member_access(uuid, uuid, uuid, boolean);
drop function if exists public.shared_with_me();
drop function if exists public.my_shares();
drop function if exists public.share_access(text, uuid, text, uuid);
drop function if exists public.shared_contact_ids();
drop function if exists public.shared_email_person_ids();
drop function if exists public.shared_bubbles(boolean);
drop function if exists public.shared_pages(boolean);
drop function if exists public.shared_refs(text, boolean);
drop function if exists public.my_incoming_grants();
drop function if exists public.sharing_create_grant(uuid, text, uuid, text, uuid, uuid, text, boolean, timestamptz);
drop function if exists public.sharing_update_grant(uuid, uuid, text, boolean, timestamptz);
drop function if exists public.sharing_revoke_grant(uuid, uuid);
drop function if exists public.sharing_create_invitation(uuid, text, text, uuid, text, int, timestamptz, jsonb);
drop function if exists public.sharing_title(text, uuid, text);
drop function if exists public.sharing_owns(uuid, text, uuid, text);
-- return types change below
drop function if exists public.my_invitations();
drop function if exists public.invitations_for_me();

-- ---------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------
create table if not exists public.section_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  grantee_id uuid not null references auth.users (id) on delete cascade,
  section text not null check (section in ('folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts')),
  group_id uuid references public.groups (id) on delete cascade, -- null: a direct connection
  created_at timestamptz not null default now(),
  constraint section_grants_not_self check (owner_id <> grantee_id)
);
create unique index if not exists section_grants_uniq on public.section_grants (
  owner_id, grantee_id, section, coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
create index if not exists section_grants_grantee_idx on public.section_grants (grantee_id, section);
create index if not exists section_grants_owner_idx on public.section_grants (owner_id, grantee_id);
create index if not exists section_grants_group_idx on public.section_grants (group_id);

-- One row per (owner, group) or (owner, connected person)
create table if not exists public.access_settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  peer_id uuid references auth.users (id) on delete cascade,
  mode text not null default 'same' check (mode in ('same', 'per_member')),
  sections text[] not null default '{}',
  apply_to_new boolean not null default false,
  allow_copy boolean not null default false,
  late uuid[] not null default '{}', -- joined later, not included (same mode, apply_to_new off)
  updated_at timestamptz not null default now(),
  constraint access_settings_scope check ((group_id is null) <> (peer_id is null)),
  constraint access_settings_sections check (
    sections <@ array['folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts']::text[]
  )
);
create unique index if not exists access_settings_group_uniq on public.access_settings (owner_id, group_id)
  where group_id is not null;
create unique index if not exists access_settings_peer_uniq on public.access_settings (owner_id, peer_id)
  where peer_id is not null;
create index if not exists access_settings_group_idx on public.access_settings (group_id);
create index if not exists access_settings_peer_idx on public.access_settings (peer_id);

create table if not exists public.access_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade, -- null: through the direct connection
  section text not null check (section in ('folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts')),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  constraint access_requests_not_self check (requester_id <> owner_id)
);
create unique index if not exists access_requests_pending_uniq on public.access_requests (
  requester_id, owner_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid), section
) where status = 'pending';
create index if not exists access_requests_owner_idx on public.access_requests (owner_id, status);
create index if not exists access_requests_requester_idx on public.access_requests (requester_id, status);
create index if not exists access_requests_group_idx on public.access_requests (group_id);

-- Direct invitations carry the inviter's switches
alter table public.invitations add column if not exists sections text[] not null default '{}';
alter table public.invitations add column if not exists allow_copy boolean not null default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'invitations_sections_check') then
    alter table public.invitations add constraint invitations_sections_check check (
      sections <@ array['folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts']::text[]
    );
  end if;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['section_grants', 'access_settings', 'access_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Read helpers (security definer; the caller always comes from auth.uid())
-- ---------------------------------------------------------------------

-- Grants that reach the caller right now: owner active, and still connected
-- (direct) or both still in the group. Internal.
create or replace function public.valid_grants_to_me()
returns setof public.section_grants
language sql
stable
security definer
set search_path = ''
as $$
  select g.*
  from public.section_grants g
  join public.profiles op on op.user_id = g.owner_id and not op.disabled
  where g.grantee_id = (select public.sharing_caller())
    and (
      (g.group_id is null and exists (
        select 1 from public.connections c
        where c.user_a = least(g.owner_id, g.grantee_id) and c.user_b = greatest(g.owner_id, g.grantee_id)))
      or (g.group_id is not null
        and exists (select 1 from public.group_members m where m.group_id = g.group_id and m.member_id = g.owner_id)
        and exists (select 1 from public.group_members m where m.group_id = g.group_id and m.member_id = g.grantee_id))
    );
$$;

-- Owners whose section the caller may read
create or replace function public.section_owners(p_section text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct g.owner_id from public.valid_grants_to_me() g where g.section = p_section;
$$;

create or replace function public.section_contact_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.contacts c where c.user_id in (select public.section_owners('contacts'));
$$;

create or replace function public.section_email_person_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.email_people e where e.user_id in (select public.section_owners('emails'));
$$;

-- What the caller may see of one owner: {owner_name, sections, copy_sections}.
-- sections is empty when there is no access (the viewing screens then show "Access was removed").
create or replace function public.view_access(p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with g as (select * from public.valid_grants_to_me() x where x.owner_id = p_owner)
  select jsonb_build_object(
    'owner_id', p_owner,
    'owner_name', case when exists (select 1 from g) then public.sharing_name(p_owner) end,
    'sections', coalesce((select jsonb_agg(distinct g.section) from g), '[]'::jsonb),
    'copy_sections', coalesce((
      select jsonb_agg(distinct g.section)
      from g
      join public.access_settings s
        on s.owner_id = g.owner_id
       and s.allow_copy
       and ((g.group_id is not null and s.group_id = g.group_id)
            or (g.group_id is null and s.peer_id = g.grantee_id))
      where g.section not in ('contacts', 'emails')
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------
-- 4. Read policies on the owners' tables (SELECT only; existing policies untouched).
--    The restrictive convi_guard of the roles migration still applies on top.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
  sec text;
  pairs text[][] := array[
    array['folders', 'folders'], array['places', 'folders'], array['custom_cadasters', 'folders'],
    array['saved_maps', 'maps'],
    array['email_people', 'emails'],
    array['hot_locations', 'hot_locations'],
    array['books', 'notes'], array['pages', 'notes'], array['bubbles', 'notes'],
    array['task_details', 'notes'], array['link_details', 'notes'],
    array['contacts', 'contacts']
  ];
  i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    t := pairs[i][1];
    sec := pairs[i][2];
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists convi_view_read on public.%I', t);
      execute format(
        'create policy convi_view_read on public.%I for select to authenticated
           using (user_id in (select public.section_owners(%L)))', t, sec);
    end if;
  end loop;

  drop policy if exists convi_view_read on public.contact_phones;
  create policy convi_view_read on public.contact_phones for select to authenticated
    using (contact_id in (select public.section_contact_ids()));
  drop policy if exists convi_view_read on public.contact_emails;
  create policy convi_view_read on public.contact_emails for select to authenticated
    using (contact_id in (select public.section_contact_ids()));
  drop policy if exists convi_view_read on public.email_addresses;
  create policy convi_view_read on public.email_addresses for select to authenticated
    using (person_id in (select public.section_email_person_ids()));
  -- reminder_details and push_subscriptions get no policy: reminders stay the owner's alone
  if to_regclass('public.reminder_details') is not null then
    execute 'drop policy if exists convi_view_read on public.reminder_details';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Internal write helpers
-- ---------------------------------------------------------------------
create or replace function public.access_clean_sections(p text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct s order by s), '{}')
  from unnest(coalesce(p, '{}')) s
  where s in ('folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts');
$$;

create or replace function public.access_sections_valid(p text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null and p <@ array['folders', 'maps', 'emails', 'hot_locations', 'notes', 'contacts']::text[];
$$;

-- The settings row for (owner, group) or (owner, peer), created when missing
create or replace function public.access_settings_for(p_owner uuid, p_group uuid, p_peer uuid)
returns public.access_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.access_settings;
begin
  insert into public.access_settings (owner_id, group_id, peer_id) values (p_owner, p_group, p_peer)
  on conflict do nothing;
  select * into s from public.access_settings
  where owner_id = p_owner
    and group_id is not distinct from p_group
    and peer_id is not distinct from p_peer
  for update;
  return s;
end;
$$;

-- Make the grants match the settings (direct connection, or a group in "same" mode)
create or replace function public.access_reconcile(p_owner uuid, p_group uuid, p_peer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.access_settings;
begin
  select * into s from public.access_settings
  where owner_id = p_owner and group_id is not distinct from p_group and peer_id is not distinct from p_peer;
  if p_group is null then
    delete from public.section_grants g
    where g.owner_id = p_owner and g.grantee_id = p_peer and g.group_id is null
      and (s.id is null or not (g.section = any (s.sections)));
    if s.id is not null then
      insert into public.section_grants (owner_id, grantee_id, section, group_id)
      select p_owner, p_peer, x, null from unnest(s.sections) x
      on conflict do nothing;
    end if;
    return;
  end if;
  if s.id is null or s.mode <> 'same' then
    return;
  end if;
  delete from public.section_grants g
  where g.owner_id = p_owner and g.group_id = p_group
    and (not (g.section = any (s.sections))
         or g.grantee_id = any (s.late)
         or not exists (select 1 from public.group_members m where m.group_id = p_group and m.member_id = g.grantee_id));
  insert into public.section_grants (owner_id, grantee_id, section, group_id)
  select p_owner, m.member_id, x, p_group
  from public.group_members m
  cross join unnest(s.sections) x
  where m.group_id = p_group and m.member_id <> p_owner and not (m.member_id = any (s.late))
  on conflict do nothing;
end;
$$;

-- Requests that are now granted count as approved
create or replace function public.access_settle_requests(p_owner uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.access_requests r
  set status = 'approved', decided_at = now()
  where r.owner_id = p_owner and r.status = 'pending'
    and exists (select 1 from public.section_grants g
                where g.owner_id = r.owner_id and g.grantee_id = r.requester_id and g.section = r.section
                  and g.group_id is not distinct from r.group_id);
$$;

-- ---------------------------------------------------------------------
-- 6. Server-only write functions. p_actor is the user id the server verified
--    from the session; every change is the actor's OWN access only.
--    Each returns {"ok": true, ...} or {"ok": false, "code": "..."}.
-- ---------------------------------------------------------------------

-- p_action / p_args:
--   sections {sections: [...]}                  "same for everyone" switches
--   mode     {mode: 'same', sections: [...]}    everyone gets exactly these (late list cleared)
--            {mode: 'per_member'}              everyone keeps what they have now
--   cell     {member, section, on}             one member, one section (per_member mode)
--   options  {apply_to_new?, allow_copy?}
--   include  {member}                          a late joiner gets the group switches
--   off      {}                                 nothing of mine is visible in this group
create or replace function public.sharing_group_access(p_actor uuid, p_group uuid, p_action text, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.access_settings;
  secs text[];
  m uuid;
  sec text;
  args jsonb := coalesce(p_args, '{}'::jsonb);
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if not exists (select 1 from public.group_members where group_id = p_group and member_id = p_actor) then
    return public.sharing_fail('not_member');
  end if;
  s := public.access_settings_for(p_actor, p_group, null);

  if p_action in ('sections', 'mode') and args ? 'sections' then
    if jsonb_typeof(args -> 'sections') <> 'array' then return public.sharing_fail('bad_section'); end if;
    secs := array(select jsonb_array_elements_text(args -> 'sections'));
    if not public.access_sections_valid(secs) then return public.sharing_fail('bad_section'); end if;
    secs := public.access_clean_sections(secs);
  end if;

  if p_action = 'sections' then
    if s.mode <> 'same' then return public.sharing_fail('wrong_mode'); end if;
    if secs is null then return public.sharing_fail('bad_section'); end if;
    update public.access_settings set sections = secs, updated_at = now() where id = s.id;
    perform public.access_reconcile(p_actor, p_group, null);

  elsif p_action = 'mode' then
    if args ->> 'mode' = 'per_member' then
      update public.access_settings set mode = 'per_member', updated_at = now() where id = s.id;
    elsif args ->> 'mode' = 'same' then
      if secs is null then return public.sharing_fail('bad_section'); end if;
      update public.access_settings set mode = 'same', sections = secs, late = '{}', updated_at = now()
      where id = s.id;
      perform public.access_reconcile(p_actor, p_group, null);
    else
      return public.sharing_fail('bad_mode');
    end if;

  elsif p_action = 'cell' then
    if s.mode <> 'per_member' then return public.sharing_fail('wrong_mode'); end if;
    m := nullif(args ->> 'member', '')::uuid;
    sec := args ->> 'section';
    if sec is null or not public.access_sections_valid(array[sec]) then return public.sharing_fail('bad_section'); end if;
    if m is null or m = p_actor
       or not exists (select 1 from public.group_members where group_id = p_group and member_id = m) then
      return public.sharing_fail('not_member');
    end if;
    if coalesce((args ->> 'on')::boolean, false) then
      insert into public.section_grants (owner_id, grantee_id, section, group_id) values (p_actor, m, sec, p_group)
      on conflict do nothing;
    else
      delete from public.section_grants
      where owner_id = p_actor and grantee_id = m and section = sec and group_id = p_group;
    end if;

  elsif p_action = 'options' then
    update public.access_settings
    set apply_to_new = coalesce((args ->> 'apply_to_new')::boolean, apply_to_new),
        allow_copy = coalesce((args ->> 'allow_copy')::boolean, allow_copy),
        updated_at = now()
    where id = s.id;

  elsif p_action = 'include' then
    m := nullif(args ->> 'member', '')::uuid;
    if m is null then return public.sharing_fail('not_member'); end if;
    update public.access_settings set late = array_remove(late, m), updated_at = now() where id = s.id;
    perform public.access_reconcile(p_actor, p_group, null);

  elsif p_action = 'off' then
    update public.access_settings set sections = '{}', updated_at = now() where id = s.id;
    delete from public.section_grants where owner_id = p_actor and group_id = p_group;

  else
    return public.sharing_fail('bad_action');
  end if;

  perform public.access_settle_requests(p_actor);
  perform public.sharing_log(p_actor, 'access.group.' || p_action, p_actor, m, p_group, null, null, args);
  return jsonb_build_object('ok', true);
exception
  when invalid_text_representation then
    return public.sharing_fail('bad_request');
end;
$$;

-- What a connected person may see of mine.
--   set {section, on} | sections {sections} | options {allow_copy} | off {}
create or replace function public.sharing_direct_access(p_actor uuid, p_peer uuid, p_action text, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.access_settings;
  secs text[];
  sec text;
  args jsonb := coalesce(p_args, '{}'::jsonb);
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if p_peer is null or p_peer = p_actor or not exists (
    select 1 from public.connections c where c.user_a = least(p_actor, p_peer) and c.user_b = greatest(p_actor, p_peer)
  ) then
    return public.sharing_fail('not_connected');
  end if;
  s := public.access_settings_for(p_actor, null, p_peer);

  if p_action = 'set' then
    sec := args ->> 'section';
    if sec is null or not public.access_sections_valid(array[sec]) then return public.sharing_fail('bad_section'); end if;
    if coalesce((args ->> 'on')::boolean, false) then
      secs := public.access_clean_sections(s.sections || sec);
    else
      secs := array_remove(s.sections, sec);
    end if;
    update public.access_settings set sections = secs, updated_at = now() where id = s.id;
  elsif p_action = 'sections' then
    if jsonb_typeof(args -> 'sections') is distinct from 'array' then return public.sharing_fail('bad_section'); end if;
    secs := array(select jsonb_array_elements_text(args -> 'sections'));
    if not public.access_sections_valid(secs) then return public.sharing_fail('bad_section'); end if;
    update public.access_settings set sections = public.access_clean_sections(secs), updated_at = now() where id = s.id;
  elsif p_action = 'options' then
    update public.access_settings
    set allow_copy = coalesce((args ->> 'allow_copy')::boolean, allow_copy), updated_at = now()
    where id = s.id;
  elsif p_action = 'off' then
    update public.access_settings set sections = '{}', updated_at = now() where id = s.id;
  else
    return public.sharing_fail('bad_action');
  end if;

  perform public.access_reconcile(p_actor, null, p_peer);
  perform public.access_settle_requests(p_actor);
  perform public.sharing_log(p_actor, 'access.direct.' || p_action, p_actor, p_peer, null, null, null, args);
  return jsonb_build_object('ok', true);
end;
$$;

-- End a direct connection: access ends in both directions
create or replace function public.sharing_disconnect(p_actor uuid, p_peer uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.connections where user_a = least(p_actor, p_peer) and user_b = greatest(p_actor, p_peer);
  if not found then return public.sharing_fail('not_connected'); end if;
  delete from public.section_grants
  where group_id is null and ((owner_id = p_actor and grantee_id = p_peer) or (owner_id = p_peer and grantee_id = p_actor));
  delete from public.access_settings
  where (owner_id = p_actor and peer_id = p_peer) or (owner_id = p_peer and peer_id = p_actor);
  update public.access_requests set status = 'cancelled', decided_at = now()
  where status = 'pending' and group_id is null
    and ((owner_id = p_actor and requester_id = p_peer) or (owner_id = p_peer and requester_id = p_actor));
  perform public.sharing_log(p_actor, 'connection.remove', p_actor, p_peer, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- "Turn everything off": nobody sees anything of mine (groups and connections)
create or replace function public.sharing_access_off_all(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.access_settings set sections = '{}', updated_at = now() where owner_id = p_actor;
  delete from public.section_grants where owner_id = p_actor;
  get diagnostics n = row_count;
  perform public.sharing_log(p_actor, 'access.off_all', p_actor, null, null, null, null,
                             jsonb_build_object('grants_removed', n));
  return jsonb_build_object('ok', true, 'removed', n);
end;
$$;

-- Ask an owner for one section (through a shared group, or the direct connection)
create or replace function public.sharing_request_access(
  p_actor uuid, p_owner uuid, p_group uuid, p_section text, p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
  n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.sharing_active_user(p_actor) or not public.sharing_active_user(p_owner) or p_owner = p_actor then
    return public.sharing_fail('forbidden');
  end if;
  if p_section is null or not public.access_sections_valid(array[p_section]) then
    return public.sharing_fail('bad_section');
  end if;
  if n is not null and char_length(n) > 200 then return public.sharing_fail('bad_note'); end if;
  if p_group is not null then
    if not exists (select 1 from public.group_members where group_id = p_group and member_id = p_actor)
       or not exists (select 1 from public.group_members where group_id = p_group and member_id = p_owner) then
      return public.sharing_fail('not_member');
    end if;
  elsif not exists (select 1 from public.connections c
                    where c.user_a = least(p_actor, p_owner) and c.user_b = greatest(p_actor, p_owner)) then
    return public.sharing_fail('not_connected');
  end if;
  if exists (select 1 from public.section_grants
             where owner_id = p_owner and grantee_id = p_actor and section = p_section
               and group_id is not distinct from p_group) then
    return public.sharing_fail('already');
  end if;
  if exists (select 1 from public.access_requests
             where requester_id = p_actor and owner_id = p_owner and section = p_section
               and group_id is not distinct from p_group and status = 'pending') then
    return public.sharing_fail('already_requested');
  end if;
  if exists (select 1 from public.access_requests
             where requester_id = p_actor and owner_id = p_owner and section = p_section
               and group_id is not distinct from p_group and status = 'declined'
               and decided_at > now() - interval '24 hours') then
    return public.sharing_fail('too_soon');
  end if;
  if (select count(*) from public.access_requests where requester_id = p_actor and status = 'pending') >= 20 then
    return public.sharing_fail('too_many_requests');
  end if;
  insert into public.access_requests (requester_id, owner_id, group_id, section, note)
  values (p_actor, p_owner, p_group, p_section, n)
  returning id into rid;
  perform public.sharing_log(p_actor, 'request.create', p_owner, p_actor, p_group, null, null,
                             jsonb_build_object('section', p_section, 'request', rid));
  return jsonb_build_object('ok', true, 'id', rid);
end;
$$;

-- The owner answers. p_scope (groups in "same" mode): 'everyone' turns the section on
-- for the whole group; 'only' switches the group to "different per member" first.
create or replace function public.sharing_answer_request(p_actor uuid, p_request uuid, p_approve boolean, p_scope text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.access_requests;
  s public.access_settings;
  res jsonb;
begin
  select * into r from public.access_requests where id = p_request and owner_id = p_actor for update;
  if r.id is null then return public.sharing_fail('not_found'); end if;
  if r.status <> 'pending' then return public.sharing_fail('not_pending'); end if;

  if not p_approve then
    update public.access_requests set status = 'declined', decided_at = now() where id = r.id;
    perform public.sharing_log(p_actor, 'request.decline', p_actor, r.requester_id, r.group_id, null, null,
                               jsonb_build_object('section', r.section, 'request', r.id));
    return jsonb_build_object('ok', true, 'approved', false);
  end if;

  if r.group_id is null then
    res := public.sharing_direct_access(p_actor, r.requester_id, 'set',
                                        jsonb_build_object('section', r.section, 'on', true));
  else
    if not exists (select 1 from public.group_members where group_id = r.group_id and member_id = r.requester_id)
       or not exists (select 1 from public.group_members where group_id = r.group_id and member_id = p_actor) then
      update public.access_requests set status = 'cancelled', decided_at = now() where id = r.id;
      return public.sharing_fail('not_member');
    end if;
    s := public.access_settings_for(p_actor, r.group_id, null);
    if s.mode = 'same' and coalesce(p_scope, '') = 'everyone' then
      update public.access_settings
      set sections = public.access_clean_sections(sections || r.section),
          late = array_remove(late, r.requester_id),
          updated_at = now()
      where id = s.id;
      perform public.access_reconcile(p_actor, r.group_id, null);
      res := jsonb_build_object('ok', true);
    elsif s.mode = 'same' and coalesce(p_scope, '') <> 'only' then
      return public.sharing_fail('bad_scope');
    else
      if s.mode = 'same' then
        update public.access_settings set mode = 'per_member', updated_at = now() where id = s.id;
      end if;
      insert into public.section_grants (owner_id, grantee_id, section, group_id)
      values (p_actor, r.requester_id, r.section, r.group_id)
      on conflict do nothing;
      res := jsonb_build_object('ok', true);
    end if;
  end if;
  if not coalesce((res ->> 'ok')::boolean, false) then
    update public.access_requests set status = 'cancelled', decided_at = now() where id = r.id;
    return res;
  end if;

  update public.access_requests set status = 'approved', decided_at = now() where id = r.id;
  perform public.access_settle_requests(p_actor);
  perform public.sharing_log(p_actor, 'request.approve', p_actor, r.requester_id, r.group_id, null, null,
                             jsonb_build_object('section', r.section, 'request', r.id, 'scope', p_scope));
  return jsonb_build_object('ok', true, 'approved', true);
end;
$$;

create or replace function public.sharing_cancel_request(p_actor uuid, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.access_requests;
begin
  update public.access_requests set status = 'cancelled', decided_at = now()
  where id = p_request and requester_id = p_actor and status = 'pending'
  returning * into r;
  if r.id is null then return public.sharing_fail('not_found'); end if;
  perform public.sharing_log(p_actor, 'request.cancel', r.owner_id, p_actor, r.group_id, null, null,
                             jsonb_build_object('section', r.section, 'request', r.id));
  return jsonb_build_object('ok', true);
end;
$$;

-- Remove a member (owner: anyone but themselves; group admin: plain members) or leave.
-- Access ends at once in BOTH directions inside this group.
create or replace function public.sharing_remove_member(p_actor uuid, p_group uuid, p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
  target_role text;
  n int;
begin
  select role into actor_role from public.group_members where group_id = p_group and member_id = p_actor;
  select role into target_role from public.group_members where group_id = p_group and member_id = p_member;
  if actor_role is null then return public.sharing_fail('forbidden'); end if;
  if target_role is null then return public.sharing_fail('not_member'); end if;
  if p_member = p_actor then
    if actor_role = 'owner' then return public.sharing_fail('owner_cannot_leave'); end if;
  elsif not (actor_role = 'owner' or (actor_role = 'admin' and target_role = 'member')) then
    return public.sharing_fail('forbidden');
  end if;
  delete from public.group_members where group_id = p_group and member_id = p_member;
  delete from public.section_grants where group_id = p_group and (owner_id = p_member or grantee_id = p_member);
  get diagnostics n = row_count;
  delete from public.access_settings where group_id = p_group and owner_id = p_member;
  update public.access_settings set late = array_remove(late, p_member) where group_id = p_group;
  update public.access_requests set status = 'cancelled', decided_at = now()
  where group_id = p_group and status = 'pending' and (owner_id = p_member or requester_id = p_member);
  perform public.sharing_log(p_actor, case when p_member = p_actor then 'group.leave' else 'group.remove_member' end,
                             null, p_member, p_group, null, null, jsonb_build_object('grants_removed', n));
  return jsonb_build_object('ok', true, 'grants_removed', n);
end;
$$;

-- p_hash: sha-256 hex of the token (the server hashes it; the token is never stored).
-- Direct invitations carry the sections the inviter will show (editable later).
create or replace function public.sharing_create_invitation(
  p_actor uuid, p_hash text, p_type text, p_group uuid, p_email text, p_max_uses int,
  p_expires timestamptz, p_sections text[], p_allow_copy boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  iid uuid;
  secs text[];
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if p_expires is null or p_expires <= now() or p_expires > now() + interval '31 days' then
    return public.sharing_fail('bad_expiry');
  end if;
  if (select count(*) from public.invitations
      where inviter_id = p_actor and status = 'pending' and expires_at > now()) >= 20 then
    return public.sharing_fail('too_many_invitations');
  end if;
  if p_email is not null and btrim(p_email) = '' then p_email := null; end if;
  if p_email is not null and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return public.sharing_fail('bad_email'); end if;
  if not public.access_sections_valid(coalesce(p_sections, '{}')) then return public.sharing_fail('bad_section'); end if;
  secs := public.access_clean_sections(p_sections);

  if p_type = 'group' then
    if not exists (select 1 from public.group_members
                   where group_id = p_group and member_id = p_actor and role in ('owner', 'admin')) then
      return public.sharing_fail('forbidden');
    end if;
    if p_max_uses is not null and p_max_uses not between 1 and 50 then return public.sharing_fail('bad_uses'); end if;
    insert into public.invitations (token_hash, inviter_id, type, group_id, locked_email, max_uses, expires_at)
    values (p_hash, p_actor, 'group', p_group, lower(btrim(p_email)), p_max_uses, p_expires)
    returning id into iid;
  elsif p_type = 'direct' then
    insert into public.invitations (token_hash, inviter_id, type, locked_email, max_uses, expires_at, sections, allow_copy)
    values (p_hash, p_actor, 'direct', lower(btrim(p_email)), 1, p_expires, secs, coalesce(p_allow_copy, false))
    returning id into iid;
  else
    return public.sharing_fail('bad_type');
  end if;

  perform public.sharing_log(p_actor, 'invite.create', p_actor, null, p_group, null, iid,
    jsonb_build_object('type', p_type, 'locked', p_email is not null, 'max_uses', p_max_uses,
                       'sections', to_jsonb(secs), 'allow_copy', coalesce(p_allow_copy, false)));
  return jsonb_build_object('ok', true, 'id', iid);
end;
$$;

-- What the invite page shows before the user confirms
create or replace function public.sharing_preview(p_actor uuid, p_hash text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb;
  i public.invitations;
begin
  f := public.sharing_find_invitation(p_actor, p_hash, p_id, false);
  if not (f ->> 'ok')::boolean then return f; end if;
  select * into i from public.invitations where id = (f ->> 'id')::uuid;
  return jsonb_build_object(
    'ok', true,
    'id', i.id,
    'type', i.type,
    'inviter_name', public.sharing_name(i.inviter_id),
    'group_name', (select g.name from public.groups g where g.id = i.group_id),
    'member_count', (select count(*) from public.group_members m where m.group_id = i.group_id),
    'expires_at', i.expires_at,
    'locked', i.locked_email is not null,
    'sections', case when i.type = 'direct' then to_jsonb(i.sections) else '[]'::jsonb end,
    'allow_copy', i.type = 'direct' and i.allow_copy,
    -- group: what members already show to people who join later
    'group_access', case when i.type = 'group' then coalesce((
      select jsonb_agg(jsonb_build_object('name', public.sharing_name(s.owner_id), 'sections', to_jsonb(s.sections)))
      from public.access_settings s
      join public.group_members m on m.group_id = s.group_id and m.member_id = s.owner_id
      where s.group_id = i.group_id and s.mode = 'same' and s.apply_to_new and cardinality(s.sections) > 0
        and public.sharing_active_user(s.owner_id)
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- Accept or decline.
-- Direct: the two people are connected and the inviter's switches apply.
-- Group: the new member sees what each member shows to people who join later; nothing else.
create or replace function public.sharing_respond(p_actor uuid, p_hash text, p_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb;
  i public.invitations;
  s public.access_settings;
begin
  f := public.sharing_find_invitation(p_actor, p_hash, p_id, true);
  if not (f ->> 'ok')::boolean then return f; end if;
  select * into i from public.invitations where id = (f ->> 'id')::uuid;

  if not p_accept then
    insert into public.invitation_uses (invitation_id, user_id, outcome) values (i.id, p_actor, 'declined');
    if i.type = 'direct' then
      update public.invitations set status = 'declined', declined_at = now() where id = i.id;
    end if;
    perform public.sharing_log(p_actor, 'invite.decline', i.inviter_id, p_actor, i.group_id, null, i.id, '{}'::jsonb);
    return jsonb_build_object('ok', true, 'accepted', false);
  end if;

  if i.type = 'group' then
    if (select count(*) from public.group_members where group_id = i.group_id) >= 50 then
      return public.sharing_fail('full');
    end if;
    insert into public.group_members (group_id, member_id, role, added_by)
    values (i.group_id, p_actor, 'member', i.inviter_id);
    for s in select * from public.access_settings x
             where x.group_id = i.group_id and x.owner_id <> p_actor and x.mode = 'same'
               and cardinality(x.sections) > 0 loop
      if s.apply_to_new then
        perform public.access_reconcile(s.owner_id, s.group_id, null);
      else
        update public.access_settings set late = array_append(array_remove(late, p_actor), p_actor) where id = s.id;
      end if;
    end loop;
  else
    insert into public.connections (user_a, user_b)
    values (least(i.inviter_id, p_actor), greatest(i.inviter_id, p_actor))
    on conflict do nothing;
    s := public.access_settings_for(i.inviter_id, null, p_actor);
    update public.access_settings
    set sections = public.access_clean_sections(sections || i.sections),
        allow_copy = allow_copy or i.allow_copy,
        updated_at = now()
    where id = s.id;
    perform public.access_reconcile(i.inviter_id, null, p_actor);
  end if;

  insert into public.invitation_uses (invitation_id, user_id, outcome) values (i.id, p_actor, 'accepted');
  update public.invitations
    set use_count = use_count + 1,
        status = case when max_uses is not null and use_count + 1 >= max_uses then 'accepted' else status end,
        accepted_by = case when type = 'direct' then p_actor else accepted_by end,
        accepted_at = now()
    where id = i.id;
  perform public.sharing_log(p_actor, 'invite.accept', i.inviter_id, p_actor, i.group_id, null, i.id,
                             jsonb_build_object('sections', to_jsonb(i.sections)));
  return jsonb_build_object('ok', true, 'accepted', true, 'type', i.type, 'group_id', i.group_id,
                            'inviter_id', i.inviter_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Read functions for the Sharing screens (scoped to the caller)
-- ---------------------------------------------------------------------

-- Invitations I created that are still pending (and recently finished ones)
create or replace function public.my_invitations()
returns table (
  invitation_id uuid, type text, group_id uuid, group_name text, locked_email text, max_uses int,
  use_count int, status text, expires_at timestamptz, created_at timestamptz, sections text[], allow_copy boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.type, i.group_id, g.name, i.locked_email, i.max_uses, i.use_count,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
         i.expires_at, i.created_at, i.sections, i.allow_copy
  from public.invitations i
  left join public.groups g on g.id = i.group_id
  where i.inviter_id = (select public.sharing_caller())
    and (i.status = 'pending' or i.created_at > now() - interval '30 days')
  order by i.created_at desc;
$$;

-- Pending invitations addressed to my account (locked to my email)
create or replace function public.invitations_for_me()
returns table (
  invitation_id uuid, type text, inviter_name text, group_name text, expires_at timestamptz,
  sections text[], allow_copy boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.type, public.sharing_name(i.inviter_id), g.name, i.expires_at, i.sections, i.allow_copy
  from public.invitations i
  join public.profiles me on me.user_id = (select public.sharing_caller())
  left join public.groups g on g.id = i.group_id
  where i.status = 'pending'
    and i.expires_at > now()
    and i.locked_email is not null
    and i.locked_email = lower(me.email)
    and i.inviter_id <> me.user_id
    and (i.max_uses is null or i.use_count < i.max_uses)
    and not exists (select 1 from public.invitation_uses u where u.invitation_id = i.id and u.user_id = me.user_id)
    and (i.type <> 'group' or not exists (select 1 from public.group_members m
                                          where m.group_id = i.group_id and m.member_id = me.user_id))
  order by i.created_at desc;
$$;

-- Everything the Sharing screens need, in one call
create or replace function public.sharing_overview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select public.sharing_caller() as uid),
  incoming as (select * from public.valid_grants_to_me())
  select case when (select uid from me) is null then null else jsonb_build_object(
    'me', (select uid from me),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'my_role', mm.role,
        'owner_id', g.owner_id,
        'settings', jsonb_build_object(
          'mode', coalesce(s.mode, 'same'),
          'sections', to_jsonb(coalesce(s.sections, '{}')),
          'apply_to_new', coalesce(s.apply_to_new, false),
          'allow_copy', coalesce(s.allow_copy, false),
          'late', to_jsonb(coalesce(s.late, '{}'))
        ),
        'members', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', o.member_id,
            'name', public.sharing_name(o.member_id),
            'role', o.role,
            'joined_at', o.joined_at,
            'active', public.sharing_active_user(o.member_id),
            'i_show', coalesce((select jsonb_agg(x.section order by x.section) from public.section_grants x
                                where x.owner_id = me.uid and x.grantee_id = o.member_id and x.group_id = g.id), '[]'::jsonb),
            'they_show', coalesce((select jsonb_agg(x.section order by x.section) from incoming x
                                   where x.owner_id = o.member_id and x.group_id = g.id), '[]'::jsonb)
          ) order by case o.role when 'owner' then 0 when 'admin' then 1 else 2 end, o.joined_at)
          from public.group_members o where o.group_id = g.id and o.member_id <> me.uid
        ), '[]'::jsonb)
      ) order by g.name)
      from me
      join public.group_members mm on mm.member_id = me.uid
      join public.groups g on g.id = mm.group_id
      left join public.access_settings s on s.owner_id = me.uid and s.group_id = g.id
    ), '[]'::jsonb),
    'connections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'peer_id', p.peer,
        'name', public.sharing_name(p.peer),
        'since', p.created_at,
        'active', public.sharing_active_user(p.peer),
        'i_show', to_jsonb(coalesce(s.sections, '{}')),
        'allow_copy', coalesce(s.allow_copy, false),
        'they_show', coalesce((select jsonb_agg(x.section order by x.section) from incoming x
                               where x.owner_id = p.peer and x.group_id is null), '[]'::jsonb)
      ) order by public.sharing_name(p.peer))
      from (select case when c.user_a = me.uid then c.user_b else c.user_a end as peer, c.created_at, me.uid
            from public.connections c, me where me.uid in (c.user_a, c.user_b)) p
      left join public.access_settings s on s.owner_id = p.uid and s.peer_id = p.peer
    ), '[]'::jsonb),
    'requests_in', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'requester_id', r.requester_id, 'requester_name', public.sharing_name(r.requester_id),
        'group_id', r.group_id, 'group_name', gg.name, 'section', r.section, 'note', r.note,
        'created_at', r.created_at,
        'mode', case when r.group_id is null then 'direct'
                     else coalesce((select s.mode from public.access_settings s
                                    where s.owner_id = me.uid and s.group_id = r.group_id), 'same') end
      ) order by r.created_at)
      from me
      join public.access_requests r on r.owner_id = me.uid and r.status = 'pending'
      left join public.groups gg on gg.id = r.group_id
      where public.sharing_active_user(r.requester_id)
    ), '[]'::jsonb),
    'requests_out', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'owner_id', r.owner_id, 'owner_name', public.sharing_name(r.owner_id),
        'group_id', r.group_id, 'group_name', gg.name, 'section', r.section, 'status', r.status,
        'created_at', r.created_at, 'decided_at', r.decided_at
      ) order by r.created_at desc)
      from me
      join public.access_requests r on r.requester_id = me.uid
       and (r.status = 'pending' or r.decided_at > now() - interval '7 days')
      left join public.groups gg on gg.id = r.group_id
    ), '[]'::jsonb)
  ) end;
$$;

-- Badge on the dashboard: invitations waiting for me + access requests to answer
create or replace function public.sharing_badge_count()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*)::int from public.invitations_for_me())
       + (select count(*)::int from public.access_requests r
          where r.owner_id = (select public.sharing_caller()) and r.status = 'pending'
            and public.sharing_active_user(r.requester_id));
$$;

-- ---------------------------------------------------------------------
-- 8. Who may call what
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.sharing_caller()',
    'public.section_owners(text)',
    'public.section_contact_ids()',
    'public.section_email_person_ids()',
    'public.view_access(uuid)',
    'public.sharing_overview()',
    'public.sharing_badge_count()',
    'public.my_groups()',
    'public.group_roster(uuid)',
    'public.sharing_people()',
    'public.my_invitations()',
    'public.invitations_for_me()',
    'public.pending_invitation_count()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;

  foreach f in array array[
    'public.valid_grants_to_me()',
    'public.access_clean_sections(text[])',
    'public.access_sections_valid(text[])',
    'public.access_settings_for(uuid, uuid, uuid)',
    'public.access_reconcile(uuid, uuid, uuid)',
    'public.access_settle_requests(uuid)',
    'public.sharing_group_access(uuid, uuid, text, jsonb)',
    'public.sharing_direct_access(uuid, uuid, text, jsonb)',
    'public.sharing_disconnect(uuid, uuid)',
    'public.sharing_access_off_all(uuid)',
    'public.sharing_request_access(uuid, uuid, uuid, text, text)',
    'public.sharing_answer_request(uuid, uuid, boolean, text)',
    'public.sharing_cancel_request(uuid, uuid)',
    'public.sharing_remove_member(uuid, uuid, uuid)',
    'public.sharing_create_invitation(uuid, text, text, uuid, text, int, timestamptz, text[], boolean)',
    'public.sharing_preview(uuid, text, uuid)',
    'public.sharing_respond(uuid, text, uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
