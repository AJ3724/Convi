-- =====================================================================
-- Checks for shared cadasters.
-- Run in the Supabase SQL editor AFTER 20270102090000_shared_cadasters.sql.
-- One transaction, rolled back at the end: nothing is left behind.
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

create function pg_temp.affected(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-0000000000a1', 'cad-test-a@example.invalid'),
  ('b1000000-0000-4000-8000-0000000000b1', 'cad-test-b@example.invalid'),
  ('c1000000-0000-4000-8000-0000000000c1', 'cad-test-s@example.invalid');
update public.profiles set role = 'super_admin' where user_id = 'c1000000-0000-4000-8000-0000000000c1';

insert into public.folders (id, user_id, name) values
  ('fa100000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-0000000000a1', 'A'),
  ('fb100000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-0000000000b1', 'B');
insert into public.places (user_id, folder_id, name, district, cadaster, city) values
  ('a1000000-0000-4000-8000-0000000000a1', 'fa100000-0000-4000-8000-000000000001', 'A1', 'Zgharta', 'Test Village', 'Test Village'),
  ('b1000000-0000-4000-8000-0000000000b1', 'fb100000-0000-4000-8000-000000000001', 'B1', 'Zgharta', 'test  village', 'My own city'),
  ('b1000000-0000-4000-8000-0000000000b1', 'fb100000-0000-4000-8000-000000000001', 'B2', 'Batroun', 'Test Village', 'Test Village');

-- ---------- adding ----------
select pg_temp.expect('A adds a cadaster',
  public.cadaster_add('a1000000-0000-4000-8000-0000000000a1', 'Zgharta', '  Test   Village ') ->> 'name', 'Test Village');
select pg_temp.expect('B adds the same name in another spelling: the stored one is returned',
  public.cadaster_add('b1000000-0000-4000-8000-0000000000b1', 'Zgharta', 'TEST village')::text,
  '{"ok": true, "name": "Test Village", "existed": true}');
select pg_temp.expect('Only one row for it',
  (select count(*) from public.shared_cadasters where district = 'Zgharta' and name ilike 'test village')::text, '1');
select pg_temp.expect('A blank name is refused',
  public.cadaster_add('a1000000-0000-4000-8000-0000000000a1', 'Zgharta', '   ') ->> 'code', 'bad_name');

-- ---------- reading and direct writes ----------
select pg_temp.as_user('b1000000-0000-4000-8000-0000000000b1');
select pg_temp.expect('B sees the cadaster A added',
  (select count(*) from public.shared_cadasters where name = 'Test Village')::text, '1');
select pg_temp.fails('B cannot insert directly', $q$insert into public.shared_cadasters (district, name) values ('Zgharta', 'X')$q$);
select pg_temp.fails('B cannot update directly', $q$update public.shared_cadasters set name = 'Hacked'$q$);
select pg_temp.fails('B cannot delete directly', $q$delete from public.shared_cadasters$q$);
select pg_temp.fails('B cannot call cadaster_add from the browser',
  $q$select public.cadaster_add('b1000000-0000-4000-8000-0000000000b1', 'Zgharta', 'Y')$q$);
select pg_temp.fails('B cannot call cadaster_rename from the browser',
  $q$select public.cadaster_rename('b1000000-0000-4000-8000-0000000000b1', gen_random_uuid(), 'Y')$q$);
select pg_temp.as_admin();

update public.profiles set disabled = true where user_id = 'b1000000-0000-4000-8000-0000000000b1';
select pg_temp.as_user('b1000000-0000-4000-8000-0000000000b1');
select pg_temp.expect('A disabled account sees nothing', (select count(*) from public.shared_cadasters)::text, '0');
select pg_temp.as_admin();
select pg_temp.expect('A disabled account cannot add',
  public.cadaster_add('b1000000-0000-4000-8000-0000000000b1', 'Zgharta', 'Z') ->> 'code', 'forbidden');
update public.profiles set disabled = false where user_id = 'b1000000-0000-4000-8000-0000000000b1';

-- ---------- renaming ----------
select pg_temp.expect('A (not super admin) cannot rename',
  public.cadaster_rename('a1000000-0000-4000-8000-0000000000a1',
    (select id from public.shared_cadasters where name = 'Test Village'), 'New Village') ->> 'code', 'forbidden');
select pg_temp.expect('Super admin renames: places of both users in Zgharta follow',
  public.cadaster_rename('c1000000-0000-4000-8000-0000000000c1',
    (select id from public.shared_cadasters where name = 'Test Village'), 'New Village') ->> 'places', '2');
select pg_temp.expect('A''s place: cadaster and city renamed',
  (select cadaster || '/' || city from public.places where name = 'A1'), 'New Village/New Village');
select pg_temp.expect('B''s place: cadaster renamed, hand-set city kept',
  (select cadaster || '/' || city from public.places where name = 'B1'), 'New Village/My own city');
select pg_temp.expect('Same name in another district is untouched',
  (select cadaster from public.places where name = 'B2'), 'Test Village');
select pg_temp.expect('Owners did not change',
  (select count(*) from public.places p join public.folders f on f.id = p.folder_id where p.user_id <> f.user_id)::text, '0');

-- rename into an existing name merges
select public.cadaster_add('a1000000-0000-4000-8000-0000000000a1', 'Zgharta', 'Other Village');
select pg_temp.expect('Rename into an existing name merges',
  public.cadaster_rename('c1000000-0000-4000-8000-0000000000c1',
    (select id from public.shared_cadasters where name = 'New Village'), 'other village') ->> 'merged', 'true');
select pg_temp.expect('Places moved to the existing name',
  (select count(*) from public.places where cadaster = 'Other Village')::text, '2');
select pg_temp.expect('One row left',
  (select count(*) from public.shared_cadasters where district = 'Zgharta' and name in ('New Village', 'Other Village'))::text, '1');

-- ---------- deleting ----------
select pg_temp.expect('A cannot delete',
  public.cadaster_delete('a1000000-0000-4000-8000-0000000000a1',
    (select id from public.shared_cadasters where name = 'Other Village')) ->> 'code', 'forbidden');
select pg_temp.expect('Super admin deletes',
  public.cadaster_delete('c1000000-0000-4000-8000-0000000000c1',
    (select id from public.shared_cadasters where name = 'Other Village')) ->> 'ok', 'true');
select pg_temp.expect('Places keep the name',
  (select count(*) from public.places where cadaster = 'Other Village')::text, '2');

do $$ begin raise notice 'ALL SHARED CADASTER CHECKS PASSED'; end $$;
rollback;
