-- =====================================================================
-- Checks for Notes → Links (saved_links).
-- Run in the Supabase SQL editor AFTER 20270105090000_saved_links.sql.
-- One transaction, rolled back at the end (throwaway @example.invalid accounts).
-- Every check prints "ok ..."; the first failure stops with "FAIL ...".
-- =====================================================================
begin;

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '{}', true);
end $$;

create function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: got %, want %', label, got, want;
  end if;
  raise notice 'ok  %', label;
end $$;

create function pg_temp.fails(label text, q text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok  % (refused: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL %: the statement was allowed', label;
end $$;

-- changes n rows? (RLS hides rows instead of raising)
create function pg_temp.affected(q text) returns int language plpgsql as $$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

insert into auth.users (id, email) values
  ('a4000000-0000-4000-8000-0000000000a4', 'links-test-a@example.invalid'),
  ('b4000000-0000-4000-8000-0000000000b4', 'links-test-b@example.invalid'),
  ('c4000000-0000-4000-8000-0000000000c4', 'links-test-c@example.invalid');

-- A saves links
select pg_temp.as_user('a4000000-0000-4000-8000-0000000000a4');
insert into public.saved_links (title, url) values ('Docs', 'https://example.com/docs'), ('Map', 'http://example.com/map');
select pg_temp.expect('A sees their 2 links', (select count(*) from public.saved_links)::text, '2');
select pg_temp.expect('user_id defaults to A',
  (select count(*) from public.saved_links where user_id = 'a4000000-0000-4000-8000-0000000000a4')::text, '2');
select pg_temp.fails('A link must be a web address', $q$insert into public.saved_links (title, url) values ('Bad', 'javascript:alert(1)')$q$);
select pg_temp.fails('A link needs a title', $q$insert into public.saved_links (title, url) values ('  ', 'https://example.com')$q$);
select pg_temp.fails('A cannot save a link for B',
  $q$insert into public.saved_links (user_id, title, url) values ('b4000000-0000-4000-8000-0000000000b4', 'X', 'https://example.com')$q$);

-- B: not allowed to see A's notes yet
select pg_temp.as_user('b4000000-0000-4000-8000-0000000000b4');
select pg_temp.expect('B sees none of A''s links', (select count(*) from public.saved_links)::text, '0');
select pg_temp.expect('B cannot delete A''s links', pg_temp.affected('delete from public.saved_links')::text, '0');

-- A lets B view Notes (direct connection)
select pg_temp.as_admin();
insert into public.connections (user_a, user_b) values ('a4000000-0000-4000-8000-0000000000a4', 'b4000000-0000-4000-8000-0000000000b4');
insert into public.section_grants (owner_id, grantee_id, section)
  values ('a4000000-0000-4000-8000-0000000000a4', 'b4000000-0000-4000-8000-0000000000b4', 'notes');
select pg_temp.as_user('b4000000-0000-4000-8000-0000000000b4');
select pg_temp.expect('With Notes shared, B can read A''s links', (select count(*) from public.saved_links)::text, '2');
select pg_temp.expect('but not change them',
  pg_temp.affected($q$update public.saved_links set title = 'Hacked'$q$)::text, '0');
select pg_temp.expect('or delete them', pg_temp.affected('delete from public.saved_links')::text, '0');
select pg_temp.as_user('c4000000-0000-4000-8000-0000000000c4');
select pg_temp.expect('C still sees nothing', (select count(*) from public.saved_links)::text, '0');

-- A disabled account sees nothing of its own
select pg_temp.as_admin();
update public.profiles set disabled = true where user_id = 'a4000000-0000-4000-8000-0000000000a4';
select pg_temp.as_user('a4000000-0000-4000-8000-0000000000a4');
select pg_temp.expect('A disabled account sees no links', (select count(*) from public.saved_links)::text, '0');
select pg_temp.as_admin();
update public.profiles set disabled = false where user_id = 'a4000000-0000-4000-8000-0000000000a4';

select pg_temp.as_user('a4000000-0000-4000-8000-0000000000a4');
select pg_temp.expect('A can rename and delete their own',
  pg_temp.affected($q$update public.saved_links set title = 'Docs v2' where title = 'Docs'$q$)::text || '/' ||
  pg_temp.affected($q$delete from public.saved_links where title = 'Map'$q$)::text, '1/1');
select pg_temp.as_admin();

do $$ begin raise notice 'ALL SAVED LINK CHECKS PASSED'; end $$;
rollback;
