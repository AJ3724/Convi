-- Accounts and roles: profiles, audit log, act-as sessions, account guards.
-- Idempotent: safe to run more than once in the Supabase SQL editor.
-- Run AFTER 20261228120000_single_locations_custom_cadasters.sql.

-- =====================================================================
-- 1. Profiles (one per auth user). The browser can only read its own row.
-- =====================================================================
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  role text not null default 'user' check (role in ('user', 'super_admin')),
  disabled boolean not null default false,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create index if not exists profiles_email_idx on public.profiles (lower(email));

alter table public.profiles enable row level security;
revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select to authenticated
  using (user_id = auth.uid());

-- =====================================================================
-- 2. Audit log of every admin action. Server (service key) only.
-- =====================================================================
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  target_id uuid, -- no foreign key: the target may be deleted later
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_target_idx on public.admin_audit_log (target_id);

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;

-- =====================================================================
-- 3. Act-as sessions: the super admin opening a user's data.
--    Users can read the rows about their own account (access history).
-- =====================================================================
create table if not exists public.act_as_sessions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);

create index if not exists act_as_sessions_open_idx
  on public.act_as_sessions (actor_id, target_id)
  where ended_at is null;
create index if not exists act_as_sessions_target_idx on public.act_as_sessions (target_id, started_at desc);

alter table public.act_as_sessions enable row level security;
revoke insert, update, delete, truncate on public.act_as_sessions from anon, authenticated;
grant select on public.act_as_sessions to authenticated;

drop policy if exists "see access to my account" on public.act_as_sessions;
create policy "see access to my account" on public.act_as_sessions
  for select to authenticated
  using (target_id = auth.uid() or actor_id = auth.uid());

-- =====================================================================
-- 4. Keep profiles in step with auth.users
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists convi_on_auth_user_created on auth.users;
create trigger convi_on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where user_id = new.id;
  return new;
end;
$$;

drop trigger if exists convi_on_auth_user_email on auth.users;
create trigger convi_on_auth_user_email
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Backfill existing users, and bootstrap the super admin
insert into public.profiles (user_id, email, display_name, created_at)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), split_part(coalesce(u.email, ''), '@', 1)),
  coalesce(u.created_at, now())
from auth.users u
on conflict (user_id) do nothing;

update public.profiles
set role = 'super_admin', disabled = false
where lower(email) = lower('anthonyjneid77@gmail.com')
  and (role <> 'super_admin' or disabled);

-- =====================================================================
-- 5. There must always be at least one active super admin
-- =====================================================================
create or replace function public.protect_last_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  losing boolean := false;
begin
  if old.role = 'super_admin' and not old.disabled then
    if tg_op = 'DELETE' then
      losing := true;
    elsif new.role <> 'super_admin' or new.disabled then
      losing := true;
    end if;
  end if;
  if losing then
    if not exists (
      select 1 from public.profiles
      where role = 'super_admin' and not disabled and user_id <> old.user_id
    ) then
      raise exception 'There must always be at least one active super admin.'
        using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists convi_protect_last_super_admin on public.profiles;
create trigger convi_protect_last_super_admin
  before update or delete on public.profiles
  for each row execute function public.protect_last_super_admin();

-- =====================================================================
-- 6. Helper functions used by RLS
-- =====================================================================

-- True unless the caller's account is disabled
create or replace function public.account_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select not p.disabled from public.profiles p where p.user_id = auth.uid()), true);
$$;

-- The user the super admin is currently acting as, or null.
-- Requires: an x-act-as request header, the caller is an active super admin,
-- and an open, unexpired act_as_sessions row that the server created.
create or replace function public.acting_for()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h text;
  t uuid;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    return null;
  end;
  if h is null or h !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  t := h::uuid;
  if exists (
    select 1
    from public.act_as_sessions s
    join public.profiles p on p.user_id = s.actor_id
    where s.actor_id = auth.uid()
      and s.target_id = t
      and s.ended_at is null
      and s.expires_at > now()
      and p.role = 'super_admin'
      and not p.disabled
  ) then
    return t;
  end if;
  return null;
end;
$$;

revoke all on function public.account_active() from public;
revoke all on function public.acting_for() from public;
grant execute on function public.account_active() to authenticated, service_role;
grant execute on function public.acting_for() to authenticated, service_role;

-- =====================================================================
-- 7. Policies on every data table that has a user_id column and RLS on.
--    Existing policies are NOT changed. Two are added:
--    - convi_act_as (permissive): the super admin may use the acted-as user's rows
--    - convi_guard (restrictive): the account must be active, and while acting
--      only the acted-as user's rows are visible
--    The user_id default becomes "the acted-as user, else me".
-- =====================================================================
do $$
declare
  r record;
  guard text;
begin
  for r in
    select c.relname, c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname not in ('profiles', 'admin_audit_log', 'act_as_sessions')
  loop
    if not r.relrowsecurity then
      raise notice 'Table public.% has a user_id column but RLS is OFF. It was not changed. Review it.', r.relname;
      continue;
    end if;

    execute format('drop policy if exists convi_act_as on public.%I', r.relname);
    execute format('drop policy if exists convi_guard on public.%I', r.relname);

    if r.relname = 'push_subscriptions' then
      -- never expose or create device subscriptions while acting as someone
      guard := '(select public.account_active()) and (select public.acting_for()) is null';
    else
      execute format(
        'create policy convi_act_as on public.%I as permissive for all to authenticated
           using (user_id = (select public.acting_for()))
           with check (user_id = (select public.acting_for()))',
        r.relname
      );
      guard := '(select public.account_active()) and ((select public.acting_for()) is null or user_id = (select public.acting_for()))';
      execute format(
        'alter table public.%I alter column user_id set default coalesce(public.acting_for(), auth.uid())',
        r.relname
      );
    end if;

    execute format(
      'create policy convi_guard on public.%I as restrictive for all to authenticated using (%s) with check (%s)',
      r.relname, guard, guard
    );
  end loop;
end;
$$;

-- =====================================================================
-- 8. Server-only functions (service key). Not callable from the browser.
-- =====================================================================

-- Sign a user out everywhere (refresh tokens stop working)
create or replace function public.admin_revoke_sessions(target uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.sessions where user_id = target;
$$;

-- Delete every row a user owns, children first (retries around foreign keys)
create or replace function public.admin_delete_user_data(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  blocked int;
  pass int := 0;
begin
  loop
    blocked := 0;
    for r in
      select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
      where n.nspname = 'public'
        and c.relkind = 'r'
        and c.relname not in ('profiles', 'admin_audit_log', 'act_as_sessions')
    loop
      begin
        execute format('delete from public.%I where user_id = $1', r.relname) using target;
      exception when foreign_key_violation then
        blocked := blocked + 1;
      end;
    end loop;
    exit when blocked = 0;
    pass := pass + 1;
    if pass > 10 then
      raise exception 'Could not delete all data for this user (foreign keys between tables).';
    end if;
  end loop;
end;
$$;

-- Tables, primary keys and foreign keys of the user data, for export and import
create or replace function public.user_data_schema()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select c.oid, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname not in ('profiles', 'admin_audit_log', 'act_as_sessions')
  )
  select jsonb_build_object(
    'tables', coalesce((select jsonb_agg(t.relname order by t.relname) from t), '[]'::jsonb),
    'pks', coalesce((
      select jsonb_agg(jsonb_build_object('table', t.relname, 'column', a.attname, 'type', format_type(a.atttypid, a.atttypmod)))
      from t
      join pg_constraint co on co.conrelid = t.oid and co.contype = 'p'
      join pg_attribute a on a.attrelid = t.oid and a.attnum = any (co.conkey)
    ), '[]'::jsonb),
    'fks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'table', t.relname, 'column', a.attname, 'ref_table', rc.relname, 'ref_column', ra.attname
      ))
      from t
      join pg_constraint co on co.conrelid = t.oid and co.contype = 'f'
      join pg_class rc on rc.oid = co.confrelid
      join pg_namespace rn on rn.oid = rc.relnamespace and rn.nspname = 'public'
      cross join lateral unnest(co.conkey, co.confkey) as k(col, rcol)
      join pg_attribute a on a.attrelid = co.conrelid and a.attnum = k.col
      join pg_attribute ra on ra.attrelid = co.confrelid and ra.attnum = k.rcol
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.admin_revoke_sessions(uuid) from public, anon, authenticated;
revoke all on function public.admin_delete_user_data(uuid) from public, anon, authenticated;
revoke all on function public.user_data_schema() from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid) to service_role;
grant execute on function public.admin_delete_user_data(uuid) to service_role;
grant execute on function public.user_data_schema() to service_role;

-- =====================================================================
-- 9. Check (optional): run as a normal user it must update 0 rows.
--    begin;
--    set local role authenticated;
--    set local request.jwt.claims = '{"sub":"<a normal user id>","role":"authenticated"}';
--    update public.profiles set role = 'super_admin' where user_id = '<that id>';  -- ERROR: permission denied
--    rollback;
-- =====================================================================
