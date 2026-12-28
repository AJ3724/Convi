-- =====================================================================
-- Groups and sharing
-- Run in the Supabase SQL editor AFTER 20261229090000_roles_and_accounts.sql.
-- Safe to run more than once.
--
-- Design (see README "Sharing"):
-- - Nothing is shared by default. A share_grants row makes one of the OWNER's
--   containers (a book, a folder, a saved map, a district, or a whole list)
--   readable by one user or by the members of one group.
-- - Recipients read the owner's live rows through extra permissive RLS policies
--   (convi_shared_read / convi_shared_edit). Existing policies are not changed.
-- - The browser has NO rights on the sharing tables. Reads go through the
--   security definer functions below (each scoped to auth.uid()); every write
--   goes through server code with the service key, which calls the
--   service-role-only sharing_* functions. Each of those is one transaction
--   and writes the sharing_events audit row.
-- - New tables use owner_id / member_id / grantee_* instead of user_id, so the
--   act-as policies and admin_delete_user_data of the roles migration leave
--   them alone; their foreign keys cascade when an account is deleted.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Preconditions
-- ---------------------------------------------------------------------
do $$
declare
  need text[] := array[
    'places.user_id', 'places.folder_id', 'places.district',
    'folders.user_id', 'books.user_id',
    'pages.user_id', 'pages.book_id',
    'bubbles.user_id', 'bubbles.page_id',
    'task_details.user_id', 'task_details.bubble_id',
    'link_details.user_id', 'link_details.bubble_id',
    'reminder_details.bubble_id',
    'saved_maps.user_id', 'hot_locations.user_id',
    'contacts.user_id', 'contact_phones.contact_id', 'contact_emails.contact_id',
    'email_people.user_id', 'email_addresses.person_id'
  ];
  missing text[] := '{}';
  x text;
begin
  if to_regclass('public.profiles') is null or to_regprocedure('public.acting_for()') is null then
    raise exception 'Run supabase/migrations/20261229090000_roles_and_accounts.sql first.';
  end if;
  foreach x in array need loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = split_part(x, '.', 1)
        and column_name = split_part(x, '.', 2)
    ) then
      missing := missing || x;
    end if;
  end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'Sharing needs these columns, which are missing: %', array_to_string(missing, ', ');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists groups_owner_idx on public.groups (owner_id);

create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  member_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  added_by uuid references auth.users (id) on delete set null,
  primary key (group_id, member_id)
);
create index if not exists group_members_member_idx on public.group_members (member_id);
create index if not exists group_members_added_by_idx on public.group_members (added_by);
create unique index if not exists group_members_one_owner on public.group_members (group_id) where role = 'owner';

-- People who accepted a direct invitation from each other (user_a < user_b)
create table if not exists public.connections (
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index if not exists connections_user_b_idx on public.connections (user_b);

create table if not exists public.share_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in (
    'book', 'folder', 'single_locations', 'district', 'saved_map', 'hot_locations', 'contacts', 'emails'
  )),
  ref_id uuid,
  ref_key text,
  grantee_user_id uuid references auth.users (id) on delete cascade,
  grantee_group_id uuid references public.groups (id) on delete cascade,
  permission text not null default 'view' check (permission in ('view', 'edit')),
  allow_copy boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint share_grants_one_grantee check ((grantee_user_id is null) <> (grantee_group_id is null)),
  constraint share_grants_not_self check (grantee_user_id is null or grantee_user_id <> owner_id),
  constraint share_grants_edit_kinds check (permission = 'view' or kind in ('book', 'folder')),
  constraint share_grants_copy_kinds check (not allow_copy or kind not in ('contacts', 'emails')),
  constraint share_grants_ref check ((kind in ('book', 'folder', 'saved_map')) = (ref_id is not null)),
  constraint share_grants_key check ((kind = 'district') = (ref_key is not null))
);
create unique index if not exists share_grants_active_uniq on public.share_grants (
  owner_id, kind,
  coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(ref_key, ''),
  coalesce(grantee_user_id, grantee_group_id)
) where revoked_at is null;
create index if not exists share_grants_user_idx on public.share_grants (grantee_user_id, kind) where revoked_at is null;
create index if not exists share_grants_group_idx on public.share_grants (grantee_group_id, kind) where revoked_at is null;
create index if not exists share_grants_owner_idx on public.share_grants (owner_id, kind, ref_id);
create index if not exists share_grants_ref_idx on public.share_grants (ref_id);
create index if not exists share_grants_created_by_idx on public.share_grants (created_by);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'), -- sha-256 hex, never the token
  inviter_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('direct', 'group')),
  group_id uuid references public.groups (id) on delete cascade,
  locked_email text check (locked_email is null or locked_email = lower(btrim(locked_email))),
  max_uses int check (max_uses is null or max_uses between 1 and 50), -- null: unlimited until expiry
  use_count int not null default 0,
  expires_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  declined_at timestamptz,
  constraint invitations_group check ((type = 'group') = (group_id is not null)),
  constraint invitations_direct_single_use check (type = 'group' or max_uses = 1)
);
create index if not exists invitations_inviter_idx on public.invitations (inviter_id, status);
create index if not exists invitations_group_idx on public.invitations (group_id);
create index if not exists invitations_email_idx on public.invitations (locked_email) where status = 'pending';
create index if not exists invitations_accepted_by_idx on public.invitations (accepted_by);

-- What a direct invitation will share once it is accepted
create table if not exists public.invitation_items (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.invitations (id) on delete cascade,
  kind text not null check (kind in (
    'book', 'folder', 'single_locations', 'district', 'saved_map', 'hot_locations', 'contacts', 'emails'
  )),
  ref_id uuid,
  ref_key text,
  permission text not null default 'view' check (permission in ('view', 'edit')),
  allow_copy boolean not null default false,
  constraint invitation_items_edit_kinds check (permission = 'view' or kind in ('book', 'folder')),
  constraint invitation_items_copy_kinds check (not allow_copy or kind not in ('contacts', 'emails')),
  constraint invitation_items_ref check ((kind in ('book', 'folder', 'saved_map')) = (ref_id is not null)),
  constraint invitation_items_key check ((kind = 'district') = (ref_key is not null))
);
create index if not exists invitation_items_invitation_idx on public.invitation_items (invitation_id);
create index if not exists invitation_items_ref_idx on public.invitation_items (ref_id);

create table if not exists public.invitation_uses (
  id bigint generated always as identity primary key,
  invitation_id uuid not null references public.invitations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  outcome text not null check (outcome in ('accepted', 'declined')),
  at timestamptz not null default now()
);
create index if not exists invitation_uses_invitation_idx on public.invitation_uses (invitation_id, user_id);
create index if not exists invitation_uses_user_idx on public.invitation_uses (user_id);

-- Failed and successful token lookups, for rate limiting
create table if not exists public.invite_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists invite_attempts_user_idx on public.invite_attempts (user_id, at);

-- Audit of sharing actions (kept apart from admin_audit_log: admins get no view into sharing)
create table if not exists public.sharing_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  owner_id uuid,
  target_user_id uuid,
  group_id uuid,
  grant_id uuid,
  invitation_id uuid,
  meta jsonb not null default '{}'::jsonb
);
create index if not exists sharing_events_actor_idx on public.sharing_events (actor_id, at desc);
create index if not exists sharing_events_target_idx on public.sharing_events (target_user_id, at desc);
create index if not exists sharing_events_owner_idx on public.sharing_events (owner_id, at desc);

-- The browser gets nothing on these tables (no policies, no grants)
do $$
declare
  t text;
begin
  foreach t in array array['groups', 'group_members', 'connections', 'share_grants', 'invitations',
                           'invitation_items', 'invitation_uses', 'invite_attempts', 'sharing_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- "Who changed it" on the tables editors can write to
alter table public.places add column if not exists updated_by uuid references auth.users (id) on delete set null;
alter table public.pages add column if not exists updated_by uuid references auth.users (id) on delete set null;
alter table public.bubbles add column if not exists updated_by uuid references auth.users (id) on delete set null;

-- Indexes for the columns the new policies use
create index if not exists places_user_folder_idx on public.places (user_id, folder_id);
create index if not exists places_user_district_idx on public.places (user_id, district);
create index if not exists folders_user_idx on public.folders (user_id);
create index if not exists books_user_idx on public.books (user_id);
create index if not exists pages_book_user_idx on public.pages (book_id, user_id);
create index if not exists bubbles_page_user_idx on public.bubbles (page_id, user_id);
create index if not exists task_details_bubble_idx on public.task_details (bubble_id);
create index if not exists link_details_bubble_idx on public.link_details (bubble_id);
create index if not exists reminder_details_bubble_idx on public.reminder_details (bubble_id);
create index if not exists saved_maps_user_idx on public.saved_maps (user_id);
create index if not exists hot_locations_user_idx on public.hot_locations (user_id);
create index if not exists contacts_user_idx on public.contacts (user_id);
create index if not exists contact_phones_contact_idx on public.contact_phones (contact_id);
create index if not exists contact_emails_contact_idx on public.contact_emails (contact_id);
create index if not exists email_people_user_idx on public.email_people (user_id);
create index if not exists email_addresses_person_idx on public.email_addresses (person_id);

-- ---------------------------------------------------------------------
-- 2. Internal helpers (security definer, fixed search_path).
--    None of them takes a user id from the browser: the ones callable by
--    "authenticated" read the caller from auth.uid().
-- ---------------------------------------------------------------------

-- The caller, if they may use shares right now: signed in, account active and
-- NOT in "Open as user" mode (an acting super admin sees only the target's own rows).
create or replace function public.sharing_caller()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is not null and public.account_active() and public.acting_for() is null
    then auth.uid()
  end;
$$;

-- Active grants that reach the caller: addressed to them, or to a group they are in
-- (and the owner is still in that group). Revoked, expired and disabled-owner grants
-- never appear.
create or replace function public.my_incoming_grants()
returns setof public.share_grants
language sql
stable
security definer
set search_path = ''
as $$
  select g.*
  from public.share_grants g
  join public.profiles op on op.user_id = g.owner_id and not op.disabled
  where (select public.sharing_caller()) is not null
    and g.revoked_at is null
    and (g.expires_at is null or g.expires_at > now())
    and g.owner_id <> (select public.sharing_caller())
    and (
      g.grantee_user_id = (select public.sharing_caller())
      or (
        g.grantee_group_id is not null
        and exists (select 1 from public.group_members m
                    where m.group_id = g.grantee_group_id and m.member_id = (select public.sharing_caller()))
        and exists (select 1 from public.group_members m
                    where m.group_id = g.grantee_group_id and m.member_id = g.owner_id)
      )
    );
$$;

-- (owner, container) pairs of one kind shared with the caller; p_edit: edit grants only
create or replace function public.shared_refs(p_kind text, p_edit boolean default false)
returns table (owner_id uuid, ref_id uuid, ref_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct g.owner_id, g.ref_id, g.ref_key
  from public.my_incoming_grants() g
  where g.kind = p_kind and (not p_edit or g.permission = 'edit');
$$;

-- Pages of shared books (only the book owner's pages)
create or replace function public.shared_pages(p_edit boolean default false)
returns table (owner_id uuid, page_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.id
  from public.pages p
  join public.shared_refs('book', p_edit) s on s.ref_id = p.book_id and s.owner_id = p.user_id;
$$;

-- Bubbles of shared books
create or replace function public.shared_bubbles(p_edit boolean default false)
returns table (owner_id uuid, bubble_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select b.user_id, b.id
  from public.bubbles b
  join public.shared_pages(p_edit) sp on sp.page_id = b.page_id and sp.owner_id = b.user_id;
$$;

create or replace function public.shared_contact_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.contacts c
  where c.user_id in (select s.owner_id from public.shared_refs('contacts') s);
$$;

create or replace function public.shared_email_person_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.email_people e
  where e.user_id in (select s.owner_id from public.shared_refs('emails') s);
$$;

-- Display name for the sharing screens (names only, never emails). Internal.
create or replace function public.sharing_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.display_name), ''), 'A Convi user')
  from public.profiles p where p.user_id = p_user;
$$;

-- Name of a shared container. Internal (it would reveal titles by id).
create or replace function public.sharing_title(p_kind text, p_ref uuid, p_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'book' then (select b.title from public.books b where b.id = p_ref)
    when 'folder' then (select f.name from public.folders f where f.id = p_ref)
    when 'saved_map' then (select m.name from public.saved_maps m where m.id = p_ref)
    when 'district' then p_key
    when 'single_locations' then 'Single locations'
    when 'hot_locations' then 'Hot locations'
    when 'contacts' then 'Contacts'
    when 'emails' then 'Emails'
  end;
$$;

-- Does p_owner own this container? Internal.
create or replace function public.sharing_owns(p_owner uuid, p_kind text, p_ref uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'book' then exists (select 1 from public.books b where b.id = p_ref and b.user_id = p_owner)
    when 'folder' then exists (select 1 from public.folders f where f.id = p_ref and f.user_id = p_owner)
    when 'saved_map' then exists (select 1 from public.saved_maps m where m.id = p_ref and m.user_id = p_owner)
    when 'district' then p_key is not null and char_length(btrim(p_key)) between 1 and 80
    when 'single_locations' then true
    when 'hot_locations' then true
    when 'contacts' then true
    when 'emails' then true
    else false
  end;
$$;

create or replace function public.sharing_log(
  p_actor uuid, p_action text, p_owner uuid default null, p_target uuid default null,
  p_group uuid default null, p_grant uuid default null, p_invitation uuid default null,
  p_meta jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.sharing_events (actor_id, action, owner_id, target_user_id, group_id, grant_id, invitation_id, meta)
  values (p_actor, p_action, p_owner, p_target, p_group, p_grant, p_invitation, coalesce(p_meta, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------
-- 3. Rows written by an editor belong to the container's owner.
--    INSERT: user_id becomes the parent's owner. UPDATE: user_id never changes,
--    and a row can't be moved under a parent that has another owner.
-- ---------------------------------------------------------------------
create or replace function public.convi_child_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent uuid;
  o uuid;
begin
  -- tg_argv: parent table, parent id column, label, 'track' to fill updated_by
  parent := nullif(to_jsonb(new) ->> tg_argv[1], '')::uuid;
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  if parent is not null then
    execute format('select user_id from public.%I where id = $1', tg_argv[0]) into o using parent;
    if o is not null then
      if tg_op = 'INSERT' then
        new.user_id := o;
      elsif o is distinct from new.user_id then
        raise exception 'This item can only be moved within its owner''s %.', tg_argv[2]
          using errcode = '42501';
      end if;
    end if;
  end if;
  if tg_argv[3] = 'track' then
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end;
$$;

drop trigger if exists convi_child_owner on public.places;
create trigger convi_child_owner before insert or update on public.places
  for each row execute function public.convi_child_owner('folders', 'folder_id', 'folders', 'track');
drop trigger if exists convi_child_owner on public.pages;
create trigger convi_child_owner before insert or update on public.pages
  for each row execute function public.convi_child_owner('books', 'book_id', 'books', 'track');
drop trigger if exists convi_child_owner on public.bubbles;
create trigger convi_child_owner before insert or update on public.bubbles
  for each row execute function public.convi_child_owner('pages', 'page_id', 'pages', 'track');
drop trigger if exists convi_child_owner on public.task_details;
create trigger convi_child_owner before insert or update on public.task_details
  for each row execute function public.convi_child_owner('bubbles', 'bubble_id', 'notes', 'no');
drop trigger if exists convi_child_owner on public.link_details;
create trigger convi_child_owner before insert or update on public.link_details
  for each row execute function public.convi_child_owner('bubbles', 'bubble_id', 'notes', 'no');
-- reminders: only when the table has its own user_id (then nobody can attach a reminder to another person's note)
do $$
begin
  drop trigger if exists convi_child_owner on public.reminder_details;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'reminder_details' and column_name = 'user_id') then
    create trigger convi_child_owner before insert or update on public.reminder_details
      for each row execute function public.convi_child_owner('bubbles', 'bubble_id', 'notes', 'no');
  end if;
end;
$$;

-- Deleting a container ends its shares and pending invitation items
create or replace function public.convi_drop_shares()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.share_grants where kind = tg_argv[0] and ref_id = old.id;
  delete from public.invitation_items where kind = tg_argv[0] and ref_id = old.id;
  return old;
end;
$$;

drop trigger if exists convi_drop_shares on public.books;
create trigger convi_drop_shares after delete on public.books
  for each row execute function public.convi_drop_shares('book');
drop trigger if exists convi_drop_shares on public.folders;
create trigger convi_drop_shares after delete on public.folders
  for each row execute function public.convi_drop_shares('folder');
drop trigger if exists convi_drop_shares on public.saved_maps;
create trigger convi_drop_shares after delete on public.saved_maps
  for each row execute function public.convi_drop_shares('saved_map');

-- ---------------------------------------------------------------------
-- 4. Policies on the existing tables (added; the existing ones are untouched).
--    All permissive, so they widen SELECT (and, for edit grants, writes) only for
--    rows a grant covers. The restrictive convi_guard of the roles migration still
--    applies on top (disabled accounts, act-as).
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['places', 'folders', 'books', 'pages', 'bubbles', 'task_details', 'link_details',
                           'reminder_details', 'saved_maps', 'hot_locations', 'contacts', 'contact_phones',
                           'contact_emails', 'email_people', 'email_addresses'] loop
    execute format('drop policy if exists convi_shared_read on public.%I', t);
    execute format('drop policy if exists convi_shared_insert on public.%I', t);
    execute format('drop policy if exists convi_shared_update on public.%I', t);
    execute format('drop policy if exists convi_shared_delete on public.%I', t);
  end loop;
end;
$$;

-- folders: the folder row itself (read only: editors can't rename or delete it)
create policy convi_shared_read on public.folders for select to authenticated
  using ((user_id, id) in (select s.owner_id, s.ref_id from public.shared_refs('folder') s));

-- places: a shared folder, the single-locations list, or a district view
create policy convi_shared_read on public.places for select to authenticated
  using (
    (user_id, folder_id) in (select s.owner_id, s.ref_id from public.shared_refs('folder') s)
    or (folder_id is null and user_id in (select s.owner_id from public.shared_refs('single_locations') s))
    or (user_id, district) in (select s.owner_id, s.ref_key from public.shared_refs('district') s)
  );
create policy convi_shared_insert on public.places for insert to authenticated
  with check ((user_id, folder_id) in (select s.owner_id, s.ref_id from public.shared_refs('folder', true) s));
create policy convi_shared_update on public.places for update to authenticated
  using ((user_id, folder_id) in (select s.owner_id, s.ref_id from public.shared_refs('folder', true) s))
  with check ((user_id, folder_id) in (select s.owner_id, s.ref_id from public.shared_refs('folder', true) s));
create policy convi_shared_delete on public.places for delete to authenticated
  using ((user_id, folder_id) in (select s.owner_id, s.ref_id from public.shared_refs('folder', true) s));

-- books (read only) and their pages
create policy convi_shared_read on public.books for select to authenticated
  using ((user_id, id) in (select s.owner_id, s.ref_id from public.shared_refs('book') s));

create policy convi_shared_read on public.pages for select to authenticated
  using ((user_id, book_id) in (select s.owner_id, s.ref_id from public.shared_refs('book') s));
create policy convi_shared_insert on public.pages for insert to authenticated
  with check ((user_id, book_id) in (select s.owner_id, s.ref_id from public.shared_refs('book', true) s));
create policy convi_shared_update on public.pages for update to authenticated
  using ((user_id, book_id) in (select s.owner_id, s.ref_id from public.shared_refs('book', true) s))
  with check ((user_id, book_id) in (select s.owner_id, s.ref_id from public.shared_refs('book', true) s));
create policy convi_shared_delete on public.pages for delete to authenticated
  using ((user_id, book_id) in (select s.owner_id, s.ref_id from public.shared_refs('book', true) s));

create policy convi_shared_read on public.bubbles for select to authenticated
  using ((user_id, page_id) in (select s.owner_id, s.page_id from public.shared_pages() s));
create policy convi_shared_insert on public.bubbles for insert to authenticated
  with check ((user_id, page_id) in (select s.owner_id, s.page_id from public.shared_pages(true) s));
create policy convi_shared_update on public.bubbles for update to authenticated
  using ((user_id, page_id) in (select s.owner_id, s.page_id from public.shared_pages(true) s))
  with check ((user_id, page_id) in (select s.owner_id, s.page_id from public.shared_pages(true) s));
create policy convi_shared_delete on public.bubbles for delete to authenticated
  using ((user_id, page_id) in (select s.owner_id, s.page_id from public.shared_pages(true) s));

-- task and link details: editors may write; reminders: read only (no one else's reminders are created)
create policy convi_shared_read on public.task_details for select to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles() s));
create policy convi_shared_insert on public.task_details for insert to authenticated
  with check ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));
create policy convi_shared_update on public.task_details for update to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s))
  with check ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));
create policy convi_shared_delete on public.task_details for delete to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));

create policy convi_shared_read on public.link_details for select to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles() s));
create policy convi_shared_insert on public.link_details for insert to authenticated
  with check ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));
create policy convi_shared_update on public.link_details for update to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s))
  with check ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));
create policy convi_shared_delete on public.link_details for delete to authenticated
  using ((user_id, bubble_id) in (select s.owner_id, s.bubble_id from public.shared_bubbles(true) s));

create policy convi_shared_read on public.reminder_details for select to authenticated
  using (bubble_id in (select s.bubble_id from public.shared_bubbles() s));

-- saved maps, hot locations, contacts, emails: read only
create policy convi_shared_read on public.saved_maps for select to authenticated
  using ((user_id, id) in (select s.owner_id, s.ref_id from public.shared_refs('saved_map') s));
create policy convi_shared_read on public.hot_locations for select to authenticated
  using (user_id in (select s.owner_id from public.shared_refs('hot_locations') s));
create policy convi_shared_read on public.contacts for select to authenticated
  using (user_id in (select s.owner_id from public.shared_refs('contacts') s));
create policy convi_shared_read on public.contact_phones for select to authenticated
  using (contact_id in (select public.shared_contact_ids()));
create policy convi_shared_read on public.contact_emails for select to authenticated
  using (contact_id in (select public.shared_contact_ids()));
create policy convi_shared_read on public.email_people for select to authenticated
  using (user_id in (select s.owner_id from public.shared_refs('emails') s));
create policy convi_shared_read on public.email_addresses for select to authenticated
  using (person_id in (select public.shared_email_person_ids()));

-- ---------------------------------------------------------------------
-- 5. Read functions for the browser (scoped to the caller)
-- ---------------------------------------------------------------------

-- What other people share with me
create or replace function public.shared_with_me()
returns table (
  grant_id uuid, owner_id uuid, owner_name text, kind text, ref_id uuid, ref_key text, title text,
  permission text, allow_copy boolean, group_id uuid, group_name text, expires_at timestamptz, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.owner_id, public.sharing_name(g.owner_id), g.kind, g.ref_id, g.ref_key,
         public.sharing_title(g.kind, g.ref_id, g.ref_key),
         g.permission, g.allow_copy, g.grantee_group_id, gr.name, g.expires_at, g.created_at
  from public.my_incoming_grants() g
  left join public.groups gr on gr.id = g.grantee_group_id
  where public.sharing_title(g.kind, g.ref_id, g.ref_key) is not null
  order by g.created_at desc;
$$;

-- What I share (active grants)
create or replace function public.my_shares()
returns table (
  grant_id uuid, kind text, ref_id uuid, ref_key text, title text, grantee_user_id uuid, grantee_name text,
  grantee_group_id uuid, group_name text, permission text, allow_copy boolean, expires_at timestamptz,
  expired boolean, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.kind, g.ref_id, g.ref_key, public.sharing_title(g.kind, g.ref_id, g.ref_key),
         g.grantee_user_id, case when g.grantee_user_id is not null then public.sharing_name(g.grantee_user_id) end,
         g.grantee_group_id, gr.name, g.permission, g.allow_copy, g.expires_at,
         (g.expires_at is not null and g.expires_at <= now()), g.created_at
  from public.share_grants g
  left join public.groups gr on gr.id = g.grantee_group_id
  where g.owner_id = (select public.sharing_caller())
    and g.revoked_at is null
  order by g.created_at desc;
$$;

-- My groups
create or replace function public.my_groups()
returns table (
  group_id uuid, name text, my_role text, owner_id uuid, owner_name text, member_count int, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, m.role, g.owner_id, public.sharing_name(g.owner_id),
         (select count(*)::int from public.group_members x where x.group_id = g.id), g.created_at
  from public.group_members m
  join public.groups g on g.id = m.group_id
  where m.member_id = (select public.sharing_caller())
  order by g.name;
$$;

-- Members of one of my groups (names only)
create or replace function public.group_roster(p_group uuid)
returns table (member_id uuid, name text, role text, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.member_id, public.sharing_name(m.member_id), m.role, m.joined_at
  from public.group_members m
  where m.group_id = p_group
    and exists (select 1 from public.group_members me
                where me.group_id = p_group and me.member_id = (select public.sharing_caller()))
  order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.joined_at;
$$;

-- People I can share with directly: my connections and the members of my groups
create or replace function public.sharing_people()
returns table (user_id uuid, name text, connected boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select public.sharing_caller() as uid),
  people as (
    select case when c.user_a = me.uid then c.user_b else c.user_a end as uid, true as connected
    from public.connections c, me
    where me.uid in (c.user_a, c.user_b)
    union
    select o.member_id, false
    from public.group_members mine
    join public.group_members o on o.group_id = mine.group_id
    cross join me
    where mine.member_id = me.uid and o.member_id <> me.uid
  )
  select p.uid, public.sharing_name(p.uid), bool_or(p.connected)
  from people p
  join public.profiles pr on pr.user_id = p.uid and not pr.disabled
  group by p.uid
  order by 2;
$$;

-- Invitations I created that are still pending (and recently finished ones)
create or replace function public.my_invitations()
returns table (
  invitation_id uuid, type text, group_id uuid, group_name text, locked_email text, max_uses int,
  use_count int, status text, expires_at timestamptz, created_at timestamptz, items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.type, i.group_id, g.name, i.locked_email, i.max_uses, i.use_count,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
         i.expires_at, i.created_at,
         coalesce((select jsonb_agg(jsonb_build_object(
                    'kind', it.kind, 'title', public.sharing_title(it.kind, it.ref_id, it.ref_key),
                    'permission', it.permission, 'allow_copy', it.allow_copy))
                  from public.invitation_items it where it.invitation_id = i.id), '[]'::jsonb)
  from public.invitations i
  left join public.groups g on g.id = i.group_id
  where i.inviter_id = (select public.sharing_caller())
    and (i.status = 'pending' or i.created_at > now() - interval '30 days')
  order by i.created_at desc;
$$;

-- Pending invitations addressed to my account (locked to my email)
create or replace function public.invitations_for_me()
returns table (
  invitation_id uuid, type text, inviter_name text, group_name text, expires_at timestamptz, items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.type, public.sharing_name(i.inviter_id), g.name, i.expires_at,
         coalesce((select jsonb_agg(jsonb_build_object(
                    'kind', it.kind, 'title', public.sharing_title(it.kind, it.ref_id, it.ref_key),
                    'permission', it.permission, 'allow_copy', it.allow_copy))
                  from public.invitation_items it where it.invitation_id = i.id), '[]'::jsonb)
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

-- My access to one container: 'owner', 'edit', 'view' or null, plus who owns it.
-- For list kinds (single_locations, hot_locations, contacts, emails, district) pass p_owner.
create or replace function public.share_access(
  p_kind text, p_ref uuid default null, p_key text default null, p_owner uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := coalesce(public.acting_for(), auth.uid());
  o uuid;
  best text;
  can_copy boolean;
begin
  if me is null then
    return null;
  end if;
  if p_kind in ('book', 'folder', 'saved_map') then
    o := case p_kind
      when 'book' then (select b.user_id from public.books b where b.id = p_ref)
      when 'folder' then (select f.user_id from public.folders f where f.id = p_ref)
      when 'saved_map' then (select m.user_id from public.saved_maps m where m.id = p_ref)
    end;
  else
    o := p_owner;
  end if;
  if o is null then
    return null;
  end if;
  if o = me then
    return jsonb_build_object('access', 'owner', 'owner_id', o);
  end if;
  select case when bool_or(g.permission = 'edit') then 'edit' else 'view' end, bool_or(g.allow_copy)
    into best, can_copy
  from public.my_incoming_grants() g
  where g.owner_id = o
    and g.kind = p_kind
    and (p_kind not in ('book', 'folder', 'saved_map') or g.ref_id = p_ref)
    and (p_kind <> 'district' or g.ref_key = p_key)
  having count(*) > 0;
  if best is null then
    return null;
  end if;
  return jsonb_build_object('access', best, 'owner_id', o, 'owner_name', public.sharing_name(o), 'allow_copy', can_copy);
end;
$$;

-- How many invitations wait for me (badge)
create or replace function public.pending_invitation_count()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.invitations_for_me();
$$;

-- ---------------------------------------------------------------------
-- 6. Write functions: service role only. p_actor is the caller id that the
--    server verified from the session. Each returns {"ok": true, ...} or
--    {"ok": false, "code": "..."}.
-- ---------------------------------------------------------------------
create or replace function public.sharing_fail(p_code text)
returns jsonb
language sql
immutable
set search_path = ''
as $$ select jsonb_build_object('ok', false, 'code', p_code); $$;

create or replace function public.sharing_active_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.user_id = p_user and not p.disabled); $$;

create or replace function public.sharing_create_group(p_actor uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
  n text := btrim(coalesce(p_name, ''));
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if char_length(n) not between 1 and 60 then return public.sharing_fail('bad_name'); end if;
  if (select count(*) from public.groups where owner_id = p_actor) >= 20 then
    return public.sharing_fail('too_many_groups');
  end if;
  insert into public.groups (owner_id, name) values (p_actor, n) returning id into gid;
  insert into public.group_members (group_id, member_id, role, added_by) values (gid, p_actor, 'owner', p_actor);
  perform public.sharing_log(p_actor, 'group.create', p_actor, null, gid, null, null, jsonb_build_object('name', n));
  return jsonb_build_object('ok', true, 'id', gid);
end;
$$;

create or replace function public.sharing_rename_group(p_actor uuid, p_group uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n text := btrim(coalesce(p_name, ''));
begin
  if char_length(n) not between 1 and 60 then return public.sharing_fail('bad_name'); end if;
  update public.groups set name = n, updated_at = now() where id = p_group and owner_id = p_actor;
  if not found then return public.sharing_fail('forbidden'); end if;
  perform public.sharing_log(p_actor, 'group.rename', p_actor, null, p_group, null, null, jsonb_build_object('name', n));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sharing_delete_group(p_actor uuid, p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n text;
begin
  delete from public.groups where id = p_group and owner_id = p_actor returning name into n;
  if n is null then return public.sharing_fail('forbidden'); end if;
  perform public.sharing_log(p_actor, 'group.delete', p_actor, null, p_group, null, null, jsonb_build_object('name', n));
  return jsonb_build_object('ok', true);
end;
$$;

-- Owner promotes a member to group admin, or demotes an admin
create or replace function public.sharing_set_member_role(p_actor uuid, p_group uuid, p_member uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_role not in ('admin', 'member') then return public.sharing_fail('bad_role'); end if;
  if not exists (select 1 from public.groups where id = p_group and owner_id = p_actor) then
    return public.sharing_fail('forbidden');
  end if;
  update public.group_members set role = p_role
  where group_id = p_group and member_id = p_member and role <> 'owner';
  if not found then return public.sharing_fail('not_member'); end if;
  perform public.sharing_log(p_actor, 'group.member_role', p_actor, p_member, p_group, null, null,
                             jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end;
$$;

-- Remove a member (owner: anyone but themselves; group admin: plain members) or leave (p_member = p_actor).
-- The member's grants to this group end at once; what others share stops reaching them at once.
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
  update public.share_grants set revoked_at = now()
  where owner_id = p_member and grantee_group_id = p_group and revoked_at is null;
  get diagnostics n = row_count;
  perform public.sharing_log(p_actor, case when p_member = p_actor then 'group.leave' else 'group.remove_member' end,
                             null, p_member, p_group, null, null, jsonb_build_object('grants_revoked', n));
  return jsonb_build_object('ok', true, 'grants_revoked', n);
end;
$$;

create or replace function public.sharing_transfer_group(p_actor uuid, p_group uuid, p_to uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_to = p_actor then return public.sharing_fail('same_user'); end if;
  if not exists (select 1 from public.groups where id = p_group and owner_id = p_actor) then
    return public.sharing_fail('forbidden');
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group and member_id = p_to)
     or not public.sharing_active_user(p_to) then
    return public.sharing_fail('not_member');
  end if;
  update public.group_members set role = 'admin' where group_id = p_group and member_id = p_actor;
  update public.group_members set role = 'owner' where group_id = p_group and member_id = p_to;
  update public.groups set owner_id = p_to, updated_at = now() where id = p_group;
  perform public.sharing_log(p_actor, 'group.transfer', p_to, p_to, p_group, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- Share one of my containers with a person I'm connected to / share a group with, or with a group I'm in.
-- An existing active grant to the same recipient is updated instead of duplicated.
create or replace function public.sharing_create_grant(
  p_actor uuid, p_kind text, p_ref uuid, p_key text, p_user uuid, p_group uuid,
  p_permission text, p_allow_copy boolean, p_expires timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
  existing uuid;
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('forbidden'); end if;
  if p_kind not in ('book', 'folder', 'single_locations', 'district', 'saved_map', 'hot_locations', 'contacts', 'emails') then
    return public.sharing_fail('bad_kind');
  end if;
  if p_kind not in ('book', 'folder', 'saved_map') then p_ref := null; end if;
  if p_kind <> 'district' then p_key := null; end if;
  -- the owner check is what makes re-sharing impossible
  if not public.sharing_owns(p_actor, p_kind, p_ref, p_key) then return public.sharing_fail('not_owner'); end if;
  if p_permission not in ('view', 'edit') or (p_permission = 'edit' and p_kind not in ('book', 'folder')) then
    return public.sharing_fail('bad_permission');
  end if;
  if p_allow_copy and p_kind in ('contacts', 'emails') then return public.sharing_fail('no_copy'); end if;
  if p_expires is not null and p_expires <= now() then return public.sharing_fail('bad_expiry'); end if;
  if (p_user is null) = (p_group is null) then return public.sharing_fail('bad_recipient'); end if;

  if p_user is not null then
    if p_user = p_actor or not public.sharing_active_user(p_user) then return public.sharing_fail('bad_recipient'); end if;
    if not exists (select 1 from public.connections c
                   where c.user_a = least(p_actor, p_user) and c.user_b = greatest(p_actor, p_user))
       and not exists (select 1 from public.group_members a join public.group_members b on b.group_id = a.group_id
                       where a.member_id = p_actor and b.member_id = p_user) then
      return public.sharing_fail('not_connected');
    end if;
  else
    if not exists (select 1 from public.group_members where group_id = p_group and member_id = p_actor) then
      return public.sharing_fail('not_member');
    end if;
  end if;

  select id into existing from public.share_grants
  where owner_id = p_actor and kind = p_kind and revoked_at is null
    and ref_id is not distinct from p_ref and ref_key is not distinct from p_key
    and grantee_user_id is not distinct from p_user and grantee_group_id is not distinct from p_group
  for update;

  if existing is not null then
    update public.share_grants
      set permission = p_permission, allow_copy = coalesce(p_allow_copy, false), expires_at = p_expires
      where id = existing;
    perform public.sharing_log(p_actor, 'grant.update', p_actor, p_user, p_group, existing, null,
      jsonb_build_object('kind', p_kind, 'permission', p_permission, 'allow_copy', p_allow_copy));
    return jsonb_build_object('ok', true, 'id', existing, 'updated', true);
  end if;

  if (select count(*) from public.share_grants where owner_id = p_actor and revoked_at is null) >= 300 then
    return public.sharing_fail('too_many_grants');
  end if;
  insert into public.share_grants (owner_id, kind, ref_id, ref_key, grantee_user_id, grantee_group_id,
                                   permission, allow_copy, expires_at, created_by)
  values (p_actor, p_kind, p_ref, p_key, p_user, p_group, p_permission, coalesce(p_allow_copy, false), p_expires, p_actor)
  returning id into gid;
  perform public.sharing_log(p_actor, 'grant.create', p_actor, p_user, p_group, gid, null,
    jsonb_build_object('kind', p_kind, 'permission', p_permission, 'allow_copy', p_allow_copy));
  return jsonb_build_object('ok', true, 'id', gid);
end;
$$;

create or replace function public.sharing_update_grant(
  p_actor uuid, p_grant uuid, p_permission text, p_allow_copy boolean, p_expires timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.share_grants;
begin
  select * into g from public.share_grants where id = p_grant and owner_id = p_actor and revoked_at is null for update;
  if g.id is null then return public.sharing_fail('not_found'); end if;
  if p_permission not in ('view', 'edit') or (p_permission = 'edit' and g.kind not in ('book', 'folder')) then
    return public.sharing_fail('bad_permission');
  end if;
  if p_allow_copy and g.kind in ('contacts', 'emails') then return public.sharing_fail('no_copy'); end if;
  if p_expires is not null and p_expires <= now() then return public.sharing_fail('bad_expiry'); end if;
  update public.share_grants set permission = p_permission, allow_copy = p_allow_copy, expires_at = p_expires
  where id = p_grant;
  perform public.sharing_log(p_actor, 'grant.update', p_actor, g.grantee_user_id, g.grantee_group_id, p_grant, null,
    jsonb_build_object('permission', p_permission, 'allow_copy', p_allow_copy));
  return jsonb_build_object('ok', true);
end;
$$;

-- The owner revokes, or the direct recipient removes a share addressed to them
create or replace function public.sharing_revoke_grant(p_actor uuid, p_grant uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.share_grants;
begin
  select * into g from public.share_grants where id = p_grant and revoked_at is null for update;
  if g.id is null or (g.owner_id <> p_actor and g.grantee_user_id is distinct from p_actor) then
    return public.sharing_fail('not_found');
  end if;
  update public.share_grants set revoked_at = now() where id = p_grant;
  perform public.sharing_log(p_actor, case when g.owner_id = p_actor then 'grant.revoke' else 'grant.leave' end,
                             g.owner_id, g.grantee_user_id, g.grantee_group_id, p_grant, null,
                             jsonb_build_object('kind', g.kind));
  return jsonb_build_object('ok', true);
end;
$$;

-- p_hash: sha-256 hex of the token (the server hashes it; the token is never stored)
create or replace function public.sharing_create_invitation(
  p_actor uuid, p_hash text, p_type text, p_group uuid, p_email text, p_max_uses int,
  p_expires timestamptz, p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  iid uuid;
  it jsonb;
  k text;
  r uuid;
  key text;
  perm text;
  cp boolean;
  n int := 0;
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
    if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
      return public.sharing_fail('no_items');
    end if;
    if jsonb_array_length(p_items) > 30 then return public.sharing_fail('too_many_items'); end if;
    insert into public.invitations (token_hash, inviter_id, type, locked_email, max_uses, expires_at)
    values (p_hash, p_actor, 'direct', lower(btrim(p_email)), 1, p_expires)
    returning id into iid;
    for it in select * from jsonb_array_elements(p_items) loop
      k := it ->> 'kind';
      r := case when k in ('book', 'folder', 'saved_map') then nullif(it ->> 'ref_id', '')::uuid end;
      key := case when k = 'district' then nullif(it ->> 'ref_key', '') end;
      perm := coalesce(it ->> 'permission', 'view');
      cp := coalesce((it ->> 'allow_copy')::boolean, false);
      if k not in ('book', 'folder', 'single_locations', 'district', 'saved_map', 'hot_locations', 'contacts', 'emails')
         or not public.sharing_owns(p_actor, k, r, key)
         or perm not in ('view', 'edit') or (perm = 'edit' and k not in ('book', 'folder'))
         or (cp and k in ('contacts', 'emails')) then
        raise exception 'bad item' using errcode = 'P0001', hint = 'not_owner';
      end if;
      insert into public.invitation_items (invitation_id, kind, ref_id, ref_key, permission, allow_copy)
      values (iid, k, r, key, perm, cp);
      n := n + 1;
    end loop;
  else
    return public.sharing_fail('bad_type');
  end if;

  perform public.sharing_log(p_actor, 'invite.create', p_actor, null, p_group, null, iid,
    jsonb_build_object('type', p_type, 'locked', p_email is not null, 'max_uses', p_max_uses, 'items', n));
  return jsonb_build_object('ok', true, 'id', iid);
exception
  when sqlstate 'P0001' then
    return public.sharing_fail('not_owner');
end;
$$;

create or replace function public.sharing_revoke_invitation(p_actor uuid, p_invitation uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invitations;
begin
  select * into i from public.invitations where id = p_invitation for update;
  if i.id is null or not (
    i.inviter_id = p_actor
    or (i.type = 'group' and exists (select 1 from public.groups g where g.id = i.group_id and g.owner_id = p_actor))
  ) then
    return public.sharing_fail('not_found');
  end if;
  if i.status <> 'pending' then return public.sharing_fail('not_pending'); end if;
  update public.invitations set status = 'revoked', revoked_at = now() where id = p_invitation;
  perform public.sharing_log(p_actor, 'invite.revoke', i.inviter_id, null, i.group_id, null, p_invitation, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- Find an invitation the actor may answer, by token hash or (for invitations locked to
-- the actor's email) by id. Failed lookups by token count towards the rate limit.
-- Returns the invitation id, or a code: invalid | rate | own | member.
create or replace function public.sharing_find_invitation(p_actor uuid, p_hash text, p_id uuid, p_lock boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invitations;
  my_email text;
  code text := null;
begin
  if not public.sharing_active_user(p_actor) then return public.sharing_fail('invalid'); end if;
  if p_hash is not null then
    if (select count(*) from public.invite_attempts
        where user_id = p_actor and not ok and at > now() - interval '15 minutes') >= 10 then
      return public.sharing_fail('rate');
    end if;
  end if;
  select lower(email) into my_email from public.profiles where user_id = p_actor;

  if p_hash is not null then
    select * into i from public.invitations where token_hash = p_hash;
  else
    select * into i from public.invitations where id = p_id and locked_email = my_email;
  end if;
  if p_lock and i.id is not null then
    select * into i from public.invitations where id = i.id for update;
  end if;

  if i.id is null
     or i.status <> 'pending'
     or i.expires_at <= now()
     or (i.max_uses is not null and i.use_count >= i.max_uses)
     or (i.locked_email is not null and i.locked_email is distinct from my_email)
     or not public.sharing_active_user(i.inviter_id)
     or exists (select 1 from public.invitation_uses u where u.invitation_id = i.id and u.user_id = p_actor)
     or (i.type = 'group' and not exists (select 1 from public.group_members m
                                          where m.group_id = i.group_id and m.member_id = i.inviter_id
                                            and m.role in ('owner', 'admin'))) then
    code := 'invalid';
  elsif i.inviter_id = p_actor then
    code := 'own';
  elsif i.type = 'group' and exists (select 1 from public.group_members m
                                     where m.group_id = i.group_id and m.member_id = p_actor) then
    code := 'member';
  end if;

  if p_hash is not null then
    insert into public.invite_attempts (user_id, ok) values (p_actor, code is null or code <> 'invalid');
  end if;
  if code is not null then return public.sharing_fail(code); end if;
  return jsonb_build_object('ok', true, 'id', i.id);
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
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', it.kind, 'title', public.sharing_title(it.kind, it.ref_id, it.ref_key),
        'permission', it.permission, 'allow_copy', it.allow_copy))
      from public.invitation_items it
      where it.invitation_id = i.id
        and public.sharing_owns(i.inviter_id, it.kind, it.ref_id, it.ref_key)
    ), '[]'::jsonb)
  );
end;
$$;

-- Accept or decline
create or replace function public.sharing_respond(p_actor uuid, p_hash text, p_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb;
  i public.invitations;
  it public.invitation_items;
  made int := 0;
  r jsonb;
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
  else
    insert into public.connections (user_a, user_b)
    values (least(i.inviter_id, p_actor), greatest(i.inviter_id, p_actor))
    on conflict do nothing;
    for it in select * from public.invitation_items where invitation_id = i.id loop
      r := public.sharing_create_grant(i.inviter_id, it.kind, it.ref_id, it.ref_key, p_actor, null,
                                       it.permission, it.allow_copy, null);
      if (r ->> 'ok')::boolean then made := made + 1; end if;
    end loop;
  end if;

  insert into public.invitation_uses (invitation_id, user_id, outcome) values (i.id, p_actor, 'accepted');
  update public.invitations
    set use_count = use_count + 1,
        status = case when max_uses is not null and use_count + 1 >= max_uses then 'accepted' else status end,
        accepted_by = case when type = 'direct' then p_actor else accepted_by end,
        accepted_at = now()
    where id = i.id;
  perform public.sharing_log(p_actor, 'invite.accept', i.inviter_id, p_actor, i.group_id, null, i.id,
                             jsonb_build_object('grants', made));
  return jsonb_build_object('ok', true, 'accepted', true, 'type', i.type, 'group_id', i.group_id, 'grants', made);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Who may call what
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  -- browser-callable (each reads the caller from auth.uid())
  foreach f in array array[
    'public.sharing_caller()',
    'public.my_incoming_grants()',
    'public.shared_refs(text, boolean)',
    'public.shared_pages(boolean)',
    'public.shared_bubbles(boolean)',
    'public.shared_contact_ids()',
    'public.shared_email_person_ids()',
    'public.shared_with_me()',
    'public.my_shares()',
    'public.my_groups()',
    'public.group_roster(uuid)',
    'public.sharing_people()',
    'public.my_invitations()',
    'public.invitations_for_me()',
    'public.share_access(text, uuid, text, uuid)',
    'public.pending_invitation_count()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;

  -- internal or server-only
  foreach f in array array[
    'public.sharing_name(uuid)',
    'public.sharing_title(text, uuid, text)',
    'public.sharing_owns(uuid, text, uuid, text)',
    'public.sharing_log(uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb)',
    'public.convi_child_owner()',
    'public.convi_drop_shares()',
    'public.sharing_fail(text)',
    'public.sharing_active_user(uuid)',
    'public.sharing_create_group(uuid, text)',
    'public.sharing_rename_group(uuid, uuid, text)',
    'public.sharing_delete_group(uuid, uuid)',
    'public.sharing_set_member_role(uuid, uuid, uuid, text)',
    'public.sharing_remove_member(uuid, uuid, uuid)',
    'public.sharing_transfer_group(uuid, uuid, uuid)',
    'public.sharing_create_grant(uuid, text, uuid, text, uuid, uuid, text, boolean, timestamptz)',
    'public.sharing_update_grant(uuid, uuid, text, boolean, timestamptz)',
    'public.sharing_revoke_grant(uuid, uuid)',
    'public.sharing_create_invitation(uuid, text, text, uuid, text, int, timestamptz, jsonb)',
    'public.sharing_revoke_invitation(uuid, uuid)',
    'public.sharing_find_invitation(uuid, text, uuid, boolean)',
    'public.sharing_preview(uuid, text, uuid)',
    'public.sharing_respond(uuid, text, uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- PostgREST picks up the new functions
notify pgrst, 'reload schema';
