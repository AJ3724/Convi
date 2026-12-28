-- Single locations (places without a folder) and custom cadasters.
-- Idempotent: safe to run more than once in the Supabase SQL editor.

-- 1. Places can exist without a folder. The foreign key and its ON DELETE CASCADE stay as they are.
alter table public.places alter column folder_id drop not null;

create index if not exists places_single_idx
  on public.places (user_id)
  where folder_id is null;

-- 2. Cadasters (villages / areas) the user added that are not in lib/areas.ts
create table if not exists public.custom_cadasters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  district text not null,
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

-- One spelling per user and district, ignoring case and extra spaces
create unique index if not exists custom_cadasters_unique_name
  on public.custom_cadasters (user_id, district, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));

alter table public.custom_cadasters enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'custom_cadasters'
      and policyname = 'own rows only'
  ) then
    create policy "own rows only" on public.custom_cadasters
      for all
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;
