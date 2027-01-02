-- =====================================================================
-- Notes → Links: saved web links with a title
-- Run in the Supabase SQL editor AFTER 20270101090000_live_screen_access.sql.
-- Safe to run more than once.
--
-- - Each user sees and changes only their own links ("own rows only").
-- - "Open as user" and disabled accounts work as on every other data table
--   (convi_act_as / convi_guard, the same policies the roles migration adds).
-- - People the owner lets view their Notes section can read them, never change them.
-- - Export, import and account deletion include the table automatically (it has user_id).
-- =====================================================================

do $$
begin
  if to_regprocedure('public.acting_for()') is null or to_regprocedure('public.account_active()') is null then
    raise exception 'Run supabase/migrations/20261229090000_roles_and_accounts.sql first.';
  end if;
  if to_regprocedure('public.section_owners(text)') is null then
    raise exception 'Run supabase/migrations/20270101090000_live_screen_access.sql first.';
  end if;
end;
$$;

create table if not exists public.saved_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default coalesce(public.acting_for(), auth.uid()) references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  url text not null check (char_length(url) <= 2000 and url ~* '^https?://[^\s]+$'),
  created_at timestamptz not null default now()
);
create index if not exists saved_links_user_idx on public.saved_links (user_id, created_at desc);

alter table public.saved_links enable row level security;
revoke all on public.saved_links from anon;
grant select, insert, update, delete on public.saved_links to authenticated;

drop policy if exists "own rows only" on public.saved_links;
create policy "own rows only" on public.saved_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists convi_act_as on public.saved_links;
create policy convi_act_as on public.saved_links as permissive for all to authenticated
  using (user_id = (select public.acting_for()))
  with check (user_id = (select public.acting_for()));

drop policy if exists convi_guard on public.saved_links;
create policy convi_guard on public.saved_links as restrictive for all to authenticated
  using ((select public.account_active()) and ((select public.acting_for()) is null or user_id = (select public.acting_for())))
  with check ((select public.account_active()) and ((select public.acting_for()) is null or user_id = (select public.acting_for())));

-- read-only for people who may view the owner's Notes
drop policy if exists convi_view_read on public.saved_links;
create policy convi_view_read on public.saved_links for select to authenticated
  using (user_id in (select public.section_owners('notes')));

notify pgrst, 'reload schema';
