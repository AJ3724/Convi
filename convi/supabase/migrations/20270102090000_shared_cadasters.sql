-- =====================================================================
-- Shared cadasters
-- Run in the Supabase SQL editor AFTER 20261228120000_single_locations_custom_cadasters.sql
-- and 20261229090000_roles_and_accounts.sql. Safe to run more than once.
--
-- Cadasters (villages / areas missing from lib/areas.ts) become ONE list for every user:
-- - any active user can add one, and it shows for everyone, now and later;
-- - only a super admin can rename or delete one. A rename also updates the places of
--   every user that use the old name in that district (one transaction, audited).
-- - The per-user custom_cadasters rows are copied in once. That table is kept as it is
--   (nothing is deleted); the app no longer reads it.
-- The table has no user_id column on purpose: it isn't anyone's personal data, so
-- export/import, "Open as user" and account deletion leave it alone.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.account_active()') is null then
    raise exception 'Run supabase/migrations/20261229090000_roles_and_accounts.sql first.';
  end if;
end;
$$;

create table if not exists public.shared_cadasters (
  id uuid primary key default gen_random_uuid(),
  district text not null check (char_length(btrim(district)) between 1 and 80),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One spelling per district, ignoring case and extra spaces
create unique index if not exists shared_cadasters_unique_name
  on public.shared_cadasters (district, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));
create index if not exists shared_cadasters_created_by_idx on public.shared_cadasters (created_by, created_at);

alter table public.shared_cadasters enable row level security;
revoke all on public.shared_cadasters from anon, authenticated;
grant select on public.shared_cadasters to authenticated;

drop policy if exists shared_cadasters_read on public.shared_cadasters;
create policy shared_cadasters_read on public.shared_cadasters for select to authenticated
  using ((select public.account_active()));

-- Everyone's existing cadasters, once per spelling (the oldest one wins)
do $$
begin
  if to_regclass('public.custom_cadasters') is not null then
    insert into public.shared_cadasters (district, name, created_by, created_at)
    select district, name, user_id, created_at
    from (
      select distinct on (c.district, lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')))
             btrim(c.district) as district, regexp_replace(btrim(c.name), '\s+', ' ', 'g') as name,
             c.user_id, c.created_at
      from public.custom_cadasters c
      where char_length(btrim(c.name)) between 1 and 80 and char_length(btrim(c.district)) between 1 and 80
      order by c.district, lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')), c.created_at
    ) x
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.cadaster_norm(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')); $$;

-- Server only. p_district was checked against lib/areas.ts by the server.
-- An existing spelling counts as success and returns the stored name.
create or replace function public.cadaster_add(p_actor uuid, p_district text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  d text := btrim(coalesce(p_district, ''));
  existing text;
begin
  if not exists (select 1 from public.profiles p where p.user_id = p_actor and not p.disabled) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if char_length(n) not between 1 and 80 or char_length(d) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'code', 'bad_name');
  end if;
  select c.name into existing from public.shared_cadasters c
  where c.district = d and public.cadaster_norm(c.name) = public.cadaster_norm(n);
  if existing is not null then
    return jsonb_build_object('ok', true, 'name', existing, 'existed', true);
  end if;
  if (select count(*) from public.shared_cadasters c
      where c.created_by = p_actor and c.created_at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  insert into public.shared_cadasters (district, name, created_by) values (d, n, p_actor)
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'name', n, 'existed', false);
end;
$$;

-- Server only, super admin. Renames for everyone and moves every user's places that use the
-- old name in this district. A name that already exists merges the two.
create or replace function public.cadaster_rename(p_actor uuid, p_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.shared_cadasters;
  n text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  target text;
  merged boolean := false;
  moved int;
begin
  if not exists (select 1 from public.profiles p
                 where p.user_id = p_actor and p.role = 'super_admin' and not p.disabled) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if char_length(n) not between 1 and 80 then return jsonb_build_object('ok', false, 'code', 'bad_name'); end if;
  select * into c from public.shared_cadasters where id = p_id for update;
  if c.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;

  select x.name into target from public.shared_cadasters x
  where x.district = c.district and x.id <> c.id and public.cadaster_norm(x.name) = public.cadaster_norm(n);

  if target is not null then
    merged := true;
    delete from public.shared_cadasters where id = c.id;
  else
    target := n;
    update public.shared_cadasters set name = n, updated_at = now() where id = c.id;
  end if;

  -- the Map builder city follows the cadaster unless it was changed by hand
  update public.places
     set cadaster = target,
         city = case when public.cadaster_norm(city) = public.cadaster_norm(c.name) then target else city end
   where district = c.district
     and public.cadaster_norm(cadaster) = public.cadaster_norm(c.name)
     and cadaster is distinct from target;
  get diagnostics moved = row_count;

  return jsonb_build_object('ok', true, 'name', target, 'merged', merged, 'places', moved, 'old_name', c.name, 'district', c.district);
end;
$$;

-- Server only, super admin. Places that use the name keep it.
create or replace function public.cadaster_delete(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.shared_cadasters;
begin
  if not exists (select 1 from public.profiles p
                 where p.user_id = p_actor and p.role = 'super_admin' and not p.disabled) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  delete from public.shared_cadasters where id = p_id returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'name', c.name, 'district', c.district);
end;
$$;

revoke all on function public.cadaster_norm(text) from public, anon;
grant execute on function public.cadaster_norm(text) to authenticated, service_role;
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.cadaster_add(uuid, text, text)',
    'public.cadaster_rename(uuid, uuid, text)',
    'public.cadaster_delete(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
