-- =====================================================================
-- Sharing: per-member access inside a group
-- Run in the Supabase SQL editor AFTER 20261230090000_groups_and_sharing.sql.
-- Safe to run more than once.
--
-- The group owner, a group admin, or the person who shared the item can hide
-- one group share from one member (e.g. "user1 can't see my hot locations").
-- Everyone else in the group keeps seeing it.
-- =====================================================================

do $$
begin
  if to_regclass('public.share_grants') is null then
    raise exception 'Run supabase/migrations/20261230090000_groups_and_sharing.sql first.';
  end if;
end;
$$;

create table if not exists public.share_grant_exclusions (
  grant_id uuid not null references public.share_grants (id) on delete cascade,
  member_id uuid not null references auth.users (id) on delete cascade,
  excluded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (grant_id, member_id)
);
create index if not exists share_grant_exclusions_member_idx on public.share_grant_exclusions (member_id);
create index if not exists share_grant_exclusions_by_idx on public.share_grant_exclusions (excluded_by);
alter table public.share_grant_exclusions enable row level security;
revoke all on public.share_grant_exclusions from anon, authenticated;

-- Same as before, plus: a group share never reaches a member it was hidden from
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
        and not exists (select 1 from public.share_grant_exclusions x
                        where x.grant_id = g.id and x.member_id = (select public.sharing_caller()))
      )
    );
$$;

-- Everything shared with one of my groups, and who it is hidden from.
-- can_manage: I may change who sees it (group owner / group admin / the person who shared it).
create or replace function public.group_shares(p_group uuid)
returns table (
  grant_id uuid, owner_id uuid, owner_name text, kind text, ref_id uuid, ref_key text, title text,
  permission text, allow_copy boolean, expires_at timestamptz, hidden_from uuid[], can_manage boolean, mine boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.sharing_caller() as uid,
           (select m.role from public.group_members m
            where m.group_id = p_group and m.member_id = public.sharing_caller()) as role
  )
  select g.id, g.owner_id, public.sharing_name(g.owner_id), g.kind, g.ref_id, g.ref_key,
         public.sharing_title(g.kind, g.ref_id, g.ref_key), g.permission, g.allow_copy, g.expires_at,
         coalesce((select array_agg(x.member_id) from public.share_grant_exclusions x where x.grant_id = g.id), '{}'),
         (me.role in ('owner', 'admin') or g.owner_id = me.uid),
         g.owner_id = me.uid
  from public.share_grants g
  cross join me
  where me.role is not null
    and g.grantee_group_id = p_group
    and g.revoked_at is null
    and (g.expires_at is null or g.expires_at > now())
    and exists (select 1 from public.group_members o where o.group_id = p_group and o.member_id = g.owner_id)
    and public.sharing_title(g.kind, g.ref_id, g.ref_key) is not null
  order by g.created_at;
$$;

-- Hide (p_hidden = true) or show again one group share for one member
create or replace function public.sharing_set_member_access(p_actor uuid, p_grant uuid, p_member uuid, p_hidden boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.share_grants;
  actor_role text;
begin
  select * into g from public.share_grants where id = p_grant and revoked_at is null;
  if g.id is null or g.grantee_group_id is null then return public.sharing_fail('not_found'); end if;
  select role into actor_role from public.group_members where group_id = g.grantee_group_id and member_id = p_actor;
  if actor_role is null or not (actor_role in ('owner', 'admin') or g.owner_id = p_actor) then
    return public.sharing_fail('forbidden');
  end if;
  if p_member = g.owner_id then return public.sharing_fail('same_user'); end if;
  if not exists (select 1 from public.group_members where group_id = g.grantee_group_id and member_id = p_member) then
    return public.sharing_fail('not_member');
  end if;
  if p_hidden then
    insert into public.share_grant_exclusions (grant_id, member_id, excluded_by)
    values (p_grant, p_member, p_actor)
    on conflict do nothing;
  else
    delete from public.share_grant_exclusions where grant_id = p_grant and member_id = p_member;
  end if;
  perform public.sharing_log(p_actor, case when p_hidden then 'grant.hide_member' else 'grant.show_member' end,
                             g.owner_id, p_member, g.grantee_group_id, p_grant, null, jsonb_build_object('kind', g.kind));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.group_shares(uuid) from public, anon;
grant execute on function public.group_shares(uuid) to authenticated, service_role;
revoke all on function public.sharing_set_member_access(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sharing_set_member_access(uuid, uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
