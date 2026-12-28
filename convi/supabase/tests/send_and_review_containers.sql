-- =====================================================================
-- Checks for Send & review of whole folders, the single-locations list, district
-- folders, notes books and saved maps (the scenario of the README):
--   A shares folder F1 (4 places) with B. B accepts and gets F2. B renames F2, edits a
--   place, deletes one, adds two, and sends the changes. A, who added a place to F1 in
--   the meantime, accepts only the rename and the 2 new places; later rejects a round,
--   then accepts all (a removal) and restores the deleted place from History.
-- Run in the Supabase SQL editor AFTER 20270104090000_send_and_review_containers.sql.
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

create function pg_temp.ok(label text, r jsonb) returns jsonb language plpgsql as $$
begin
  if not coalesce((r ->> 'ok')::boolean, false) then
    raise exception 'FAIL %: %', label, r;
  end if;
  raise notice 'ok  %', label;
  return r;
end $$;

create function pg_temp.code(label text, r jsonb, want text) returns void language plpgsql as $$
begin
  if coalesce(r ->> 'code', 'ok') <> want then
    raise exception 'FAIL %: got %, want code %', label, r, want;
  end if;
  raise notice 'ok  % (%)', label, want;
end $$;

-- What the server builds for "Accept all": every change of the proposal on my version now
-- (children only I have, the "mine:" ones, stay)
create function pg_temp.merge_all(r jsonb) returns jsonb language sql as $$
  select jsonb_set(r -> 'current' || jsonb_build_object('fields', r -> 'proposed' -> 'fields'), '{children}',
    coalesce((select jsonb_object_agg(c.key, c.value || coalesce((
        select jsonb_agg(m) from jsonb_array_elements(r -> 'current' -> 'children' -> c.key) m
        where not exists (select 1 from jsonb_array_elements(r -> 'base' -> 'children' -> c.key) b where b ->> 'k' = m ->> 'k')
          and not exists (select 1 from jsonb_array_elements(c.value) p where p ->> 'k' = m ->> 'k')), '[]'::jsonb))
      from jsonb_each(r -> 'proposed' -> 'children') c), '{}'::jsonb))
$$;

create function pg_temp.a() returns uuid language sql as $$ select 'a3000000-0000-4000-8000-0000000000a3'::uuid $$;
create function pg_temp.b() returns uuid language sql as $$ select 'b3000000-0000-4000-8000-0000000000b3'::uuid $$;
create function pg_temp.c() returns uuid language sql as $$ select 'c3000000-0000-4000-8000-0000000000c3'::uuid $$;
create function pg_temp.f1() returns uuid language sql as $$ select 'f3000000-0000-4000-8000-0000000000f1'::uuid $$;
create function pg_temp.bk() returns uuid language sql as $$ select 'f3000000-0000-4000-8000-0000000000b1'::uuid $$;
create function pg_temp.pg1() returns uuid language sql as $$ select 'f3000000-0000-4000-8000-0000000000e1'::uuid $$;
create function pg_temp.pg2() returns uuid language sql as $$ select 'f3000000-0000-4000-8000-0000000000e2'::uuid $$;

-- the names of the places in a folder, sorted, as text
create function pg_temp.names(f uuid) returns text language sql as $$
  select string_agg(name, ', ' order by name) from public.places where folder_id = f
$$;

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;
create temp table t_rev (name text primary key, r jsonb);
grant all on t_rev to authenticated;

insert into auth.users (id, email) values
  (pg_temp.a(), 'snrc-test-a@example.invalid'),
  (pg_temp.b(), 'snrc-test-b@example.invalid'),
  (pg_temp.c(), 'snrc-test-c@example.invalid');
update public.profiles set display_name = 'Test ' || upper(substr(email, 11, 1)) where email like 'snrc-test-%@example.invalid';
insert into public.connections (user_a, user_b) values (least(pg_temp.a(), pg_temp.b()), greatest(pg_temp.a(), pg_temp.b()));

insert into public.folders (id, user_id, name, color, position) values (pg_temp.f1(), pg_temp.a(), 'F1', '#000000', 0);
insert into public.places (user_id, folder_id, name, destination, phone, latitude, longitude, district, cadaster, city) values
  (pg_temp.a(), pg_temp.f1(), 'Bakery', 'Main road', '+96171123456', 33.9, 35.5, 'Akkar', 'Halba', 'Halba'),
  (pg_temp.a(), pg_temp.f1(), 'Garage', null, null, 33.8, 35.6, 'Akkar', 'Halba', 'Halba'),
  (pg_temp.a(), pg_temp.f1(), 'Mill', null, null, 33.7, 35.7, 'Akkar', 'Halba', 'Halba'),
  (pg_temp.a(), pg_temp.f1(), 'School', null, null, 33.6, 35.8, 'Akkar', 'Halba', 'Halba');

-- ---------- 1. Send and accept a folder ----------
select pg_temp.code('A cannot send the folder to C (not connected)',
  public.snr_send(pg_temp.a(), pg_temp.c(), 'folder', pg_temp.f1(), null), 'cannot_send');
select pg_temp.code('B cannot send A''s folder',
  public.snr_send(pg_temp.b(), pg_temp.a(), 'folder', pg_temp.f1(), null), 'not_found');
insert into t_ids select 'tr', (pg_temp.ok('A sends F1 to B',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'folder', pg_temp.f1(), 'Our shops')) ->> 'id')::uuid;
select pg_temp.expect('The folder snapshot carries 4 places and no row ids or owners',
  (select jsonb_array_length(snapshot -> 'children' -> 'places')::text || '/' ||
          (snapshot::text ~ '(a3000000|f3000000|user_id|folder_id)')::text
   from public.snr_transfers where id = (select id from t_ids where name = 'tr')), '4/false');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees the folder in Received',
  (select x ->> 'kind' || ':' || (x ->> 'title') from jsonb_array_elements(public.snr_overview() -> 'received') x), 'folder:F1');
select pg_temp.as_admin();

insert into t_ids select 'f2', (pg_temp.ok('B accepts',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B has a new folder F2 with the 4 places',
  (select name from public.folders where id = (select id from t_ids where name = 'f2') and user_id = pg_temp.b())
  || '/' || pg_temp.names((select id from t_ids where name = 'f2')), 'F1/Bakery, Garage, Mill, School');
select pg_temp.expect('B''s places are B''s own rows',
  (select count(*) from public.places where folder_id = (select id from t_ids where name = 'f2') and user_id = pg_temp.b())::text, '4');
insert into t_ids select 'link', id from public.snr_links where kind = 'folder' and b_item = (select id from t_ids where name = 'f2');
select pg_temp.expect('Every copied place is paired with its origin',
  (select count(*) from public.snr_keys k
   join public.places pa on pa.id::text = k.a_row and pa.user_id = pg_temp.a()
   join public.places pb on pb.id::text = k.b_row and pb.user_id = pg_temp.b() and pb.name = pa.name
   where k.link_id = (select id from t_ids where name = 'link') and k.coll = 'places')::text, '4');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B: linked, nothing changed',
  (select x ->> 'changed' || '/' || (x ->> 'peer_name') from jsonb_array_elements(public.snr_my_links('folder')) x), 'false/Test A');
select pg_temp.as_admin();

-- ---------- 2. B renames F2, edits one, deletes one, adds two; A adds one to F1 ----------
update public.folders set name = 'F2 renamed' where id = (select id from t_ids where name = 'f2');
update public.places set destination = 'Old road' where folder_id = (select id from t_ids where name = 'f2') and name = 'Bakery';
delete from public.places where folder_id = (select id from t_ids where name = 'f2') and name = 'Mill';
insert into public.places (user_id, folder_id, name, latitude, longitude, district, cadaster, city) values
  (pg_temp.b(), (select id from t_ids where name = 'f2'), 'Pharmacy', 33.5, 35.9, 'Akkar', 'Halba', 'Halba'),
  (pg_temp.b(), (select id from t_ids where name = 'f2'), 'Clinic', 33.4, 35.95, 'Akkar', 'Halba', 'Halba');
insert into public.places (user_id, folder_id, name, district) values (pg_temp.a(), pg_temp.f1(), 'Zoo (A later)', 'Akkar');
select pg_temp.expect('A''s F1 is untouched by B''s edits', pg_temp.names(pg_temp.f1()),
  'Bakery, Garage, Mill, School, Zoo (A later)');

insert into t_ids select 'p1', (pg_temp.ok('B sends the changes',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), 'Renamed, fixed, cleaned')) ->> 'id')::uuid;

-- ---------- 3. A reviews: accept the rename and the 2 new places only ----------
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p1', public.snr_review((select id from t_ids where name = 'p1'));
select pg_temp.as_admin();
select pg_temp.expect('Review: base 4, proposed 5 (4 - 1 + 2), mine 5 (4 + A''s own)',
  (select jsonb_array_length(r -> 'base' -> 'children' -> 'places')::text || '/' ||
          jsonb_array_length(r -> 'proposed' -> 'children' -> 'places')::text || '/' ||
          jsonb_array_length(r -> 'current' -> 'children' -> 'places')::text from t_rev where name = 'p1'), '4/5/5');
select pg_temp.expect('The renamed folder and the edited place keep their keys (changed, not removed + added)',
  (select (r -> 'proposed' -> 'fields' ->> 'name') || '/' || count(*)::text
   from t_rev, jsonb_array_elements(r -> 'proposed' -> 'children' -> 'places') p
   where name = 'p1' and exists (select 1 from jsonb_array_elements(r -> 'base' -> 'children' -> 'places') b where b ->> 'k' = p ->> 'k')
   group by r), 'F2 renamed/3');
select pg_temp.expect('A''s later place is A''s own (not in base or proposal, so never shown as removed)',
  (select count(*) from t_rev, jsonb_array_elements(r -> 'current' -> 'children' -> 'places') m
   where name = 'p1' and m ->> 'k' like 'mine:%' and m ->> 'name' = 'Zoo (A later)')::text, '1');
select pg_temp.expect('The review says where A''s folder is', coalesce((select r ->> 'scope' from t_rev where name = 'p1'), 'null'), 'null');

create temp table t_new as
  select e from t_rev, jsonb_array_elements(r -> 'proposed' -> 'children' -> 'places') e
  where name = 'p1' and not exists (select 1 from jsonb_array_elements(r -> 'base' -> 'children' -> 'places') b where b ->> 'k' = e ->> 'k');
select pg_temp.expect('Two added places', (select string_agg(e ->> 'name', ', ' order by e ->> 'name') from t_new), 'Clinic, Pharmacy');

select pg_temp.code('A stale hash is refused',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), 'not-the-hash', 'selected', array['x'],
    (select r -> 'current' from t_rev where name = 'p1'), (select r -> 'base' from t_rev where name = 'p1'), false, false), 'stale');
select pg_temp.code('A place with a bad latitude is refused, nothing changes',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev where name = 'p1'),
    'selected', array['x'],
    (select jsonb_set(r -> 'current', '{children,places}', '[{"k":"x","name":"Bad","latitude":500}]') from t_rev where name = 'p1'),
    (select r -> 'base' from t_rev where name = 'p1'), false, false), 'bad_snapshot');
select pg_temp.code('A place without a name is refused',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev where name = 'p1'),
    'selected', array['x'],
    (select jsonb_set(r -> 'current', '{children,places}', '[{"k":"x","name":""}]') from t_rev where name = 'p1'),
    (select r -> 'base' from t_rev where name = 'p1'), false, false), 'bad_snapshot');
select pg_temp.expect('F1 unchanged after refused applies', pg_temp.names(pg_temp.f1()) || '/' ||
  (select name from public.folders where id = pg_temp.f1()), 'Bakery, Garage, Mill, School, Zoo (A later)/F1');

select pg_temp.ok('A accepts the rename and the 2 new places (a crafted folder_id/user_id is ignored)',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev where name = 'p1'),
    'selected', array['f:name', 'c:places:1', 'c:places:2'],
    (select jsonb_set(jsonb_set(r -> 'current', '{fields,name}', r -> 'proposed' -> 'fields' -> 'name'),
       '{children,places}', (r -> 'current' -> 'children' -> 'places')
         || (select jsonb_agg(e || jsonb_build_object('user_id', pg_temp.c(), 'folder_id', gen_random_uuid())) from t_new))
     from t_rev where name = 'p1'),
    (select jsonb_set(jsonb_set(r -> 'base', '{fields,name}', r -> 'proposed' -> 'fields' -> 'name'),
       '{children,places}', (r -> 'base' -> 'children' -> 'places') || (select jsonb_agg(e) from t_new))
     from t_rev where name = 'p1'),
    false, false));
select pg_temp.expect('F1 keeps its id, has the new name and exactly those changes',
  (select name from public.folders where id = pg_temp.f1()) || '/' || pg_temp.names(pg_temp.f1()),
  'F2 renamed/Bakery, Clinic, Garage, Mill, Pharmacy, School, Zoo (A later)');
select pg_temp.expect('The edit B made to Bakery was not taken',
  coalesce((select destination from public.places where folder_id = pg_temp.f1() and name = 'Bakery'), 'null'), 'Main road');
select pg_temp.expect('The new places are A''s own rows in F1',
  (select count(*) from public.places where folder_id = pg_temp.f1() and user_id = pg_temp.a())::text || '/' ||
  (select count(*) from public.places where user_id = pg_temp.c())::text, '7/0');
select pg_temp.expect('The new places are paired with B''s',
  (select count(*) from public.snr_keys k join public.places pa on pa.id::text = k.a_row
   where k.link_id = (select id from t_ids where name = 'link') and pa.name in ('Clinic', 'Pharmacy'))::text, '2');
select pg_temp.expect('B''s F2 keeps all of B''s edits',
  (select name from public.folders where id = (select id from t_ids where name = 'f2')) || '/' ||
  pg_temp.names((select id from t_ids where name = 'f2')) || '/' ||
  (select destination from public.places where folder_id = (select id from t_ids where name = 'f2') and name = 'Bakery'),
  'F2 renamed/Bakery, Clinic, Garage, Pharmacy, School/Old road');
select pg_temp.expect('History keeps A''s previous folder version',
  (select count(*)::text || '/' || max(jsonb_array_length(snapshot -> 'children' -> 'places'))::text
   from public.snr_versions where owner_id = pg_temp.a() and kind = 'folder' and item_id = pg_temp.f1()), '1/5');

-- ---------- 4. Another round, rejected with a reason ----------
update public.places set name = 'Garage (closed)' where folder_id = (select id from t_ids where name = 'f2') and name = 'Garage';
insert into t_ids select 'p2', (pg_temp.ok('B sends another round',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
select pg_temp.ok('A rejects it with a reason',
  public.snr_reject(pg_temp.a(), (select id from t_ids where name = 'p2'), 'The garage is still open'));
select pg_temp.expect('F1 unchanged by the rejection', pg_temp.names(pg_temp.f1()),
  'Bakery, Clinic, Garage, Mill, Pharmacy, School, Zoo (A later)');
select pg_temp.expect('B keeps F2', pg_temp.names((select id from t_ids where name = 'f2')),
  'Bakery, Clinic, Garage (closed), Pharmacy, School');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees the reason in Sent',
  (select x ->> 'status' || ': ' || (x ->> 'decision_note') from jsonb_array_elements(public.snr_overview() -> 'sent') x
   where x ->> 'id' = (select id from t_ids where name = 'p2')::text), 'rejected: The garage is still open');
select pg_temp.as_admin();

-- ---------- 5. Accept all (with a removal), then Restore from History ----------
insert into t_ids select 'p3', (pg_temp.ok('B sends again',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p3', public.snr_review((select id from t_ids where name = 'p3'));
select pg_temp.as_admin();
select pg_temp.expect('The proposal removes Mill (in the base, not in the proposal)',
  (select string_agg(b ->> 'name', ',') from t_rev, jsonb_array_elements(r -> 'base' -> 'children' -> 'places') b
   where name = 'p3' and not exists (select 1 from jsonb_array_elements(r -> 'proposed' -> 'children' -> 'places') p where p ->> 'k' = b ->> 'k')),
  'Mill');
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p3'), (select r ->> 'current_hash' from t_rev where name = 'p3'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p3'),
    (select r -> 'proposed' from t_rev where name = 'p3'), true, false));
select pg_temp.expect('Mill was deleted in F1, A''s own later place stays',
  pg_temp.names(pg_temp.f1()), 'Bakery, Clinic, Garage (closed), Pharmacy, School, Zoo (A later)');
select pg_temp.expect('Bakery now has B''s destination',
  (select destination from public.places where folder_id = pg_temp.f1() and name = 'Bakery'), 'Old road');
select pg_temp.as_user(pg_temp.a());
select pg_temp.expect('A: only A''s own place differs now',
  (select x ->> 'changed' from jsonb_array_elements(public.snr_my_links('folder')) x), 'true');
create temp table t_hist as select public.snr_history('folder', pg_temp.f1()) as h;
select pg_temp.as_admin();
grant all on t_hist to authenticated;
select pg_temp.expect('Two versions in History, the newest still has Mill',
  (select jsonb_array_length(h -> 'versions')::text || '/' ||
     (select count(*) from jsonb_array_elements(h -> 'versions' -> 0 -> 'snapshot' -> 'children' -> 'places') p where p ->> 'name' = 'Mill')::text
   from t_hist), '2/1');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B cannot read A''s folder history', coalesce(public.snr_history('folder', pg_temp.f1())::text, 'null'), 'null');
select pg_temp.as_admin();
select pg_temp.code('Restore with a stale hash is refused',
  public.snr_restore(pg_temp.a(), ((select h -> 'versions' -> 0 ->> 'id' from t_hist))::uuid, 'nope'), 'stale');
select pg_temp.ok('A restores the version before "accept all"',
  public.snr_restore(pg_temp.a(), ((select h -> 'versions' -> 0 ->> 'id' from t_hist))::uuid, (select h ->> 'current_hash' from t_hist)));
select pg_temp.expect('Restore brought the deleted place back (and undid the edits)',
  pg_temp.names(pg_temp.f1()) || '/' || (select destination from public.places where folder_id = pg_temp.f1() and name = 'Bakery'),
  'Bakery, Clinic, Garage, Mill, Pharmacy, School, Zoo (A later)/Main road');
select pg_temp.expect('The restored place is paired again with its old link key',
  (select count(*) from public.snr_keys k join public.places pa on pa.id::text = k.a_row
   where k.link_id = (select id from t_ids where name = 'link') and pa.name = 'Mill')::text, '1');
select pg_temp.expect('B''s F2 was never touched',
  pg_temp.names((select id from t_ids where name = 'f2')), 'Bakery, Clinic, Garage (closed), Pharmacy, School');

-- ---------- 6. The single-locations list ----------
insert into public.places (user_id, folder_id, name, district, cadaster) values
  (pg_temp.a(), null, 'Lone tree', 'Akkar', 'Halba'), (pg_temp.a(), null, 'Kiosk', 'Batroun', 'Batroun');
insert into t_ids select 'single', public.snr_scope_id(pg_temp.a(), 'single');
select pg_temp.expect('The single list has one stable id',
  (public.snr_scope_id(pg_temp.a(), 'single') = (select id from t_ids where name = 'single'))::text, 'true');
select pg_temp.expect('A scope id for nonsense is refused', coalesce(public.snr_scope_id(pg_temp.a(), 'all')::text, 'null'), 'null');
insert into t_ids select 'tr_single', (pg_temp.ok('A sends the single-locations list',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'folder', (select id from t_ids where name = 'single'), null)) ->> 'id')::uuid;
insert into t_ids select 'b_single', (pg_temp.ok('B accepts it (as a regular folder)',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_single'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B''s copy is a folder with both places',
  (select name from public.folders where id = (select id from t_ids where name = 'b_single')) || '/' ||
  pg_temp.names((select id from t_ids where name = 'b_single')), 'Single locations/Kiosk, Lone tree');
insert into public.places (user_id, folder_id, name, district) values
  (pg_temp.b(), (select id from t_ids where name = 'b_single'), 'New spot', 'Batroun');
update public.folders set name = 'Renamed by B' where id = (select id from t_ids where name = 'b_single');
insert into t_ids select 'link_single', id from public.snr_links where b_item = (select id from t_ids where name = 'b_single');
insert into t_ids select 'p4', (pg_temp.ok('B sends a new spot',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link_single'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p4', public.snr_review((select id from t_ids where name = 'p4'));
select pg_temp.expect('A''s review knows it is the single list', (select r ->> 'scope' from t_rev where name = 'p4'), 'single');
select pg_temp.expect('A''s Linked list too',
  (select x ->> 'scope' from jsonb_array_elements(public.snr_my_links('folder')) x where x ->> 'link_id' = (select id from t_ids where name = 'link_single')::text),
  'single');
select pg_temp.expect('A can find the list''s id', (public.snr_my_scopes() ->> 'single'), (select id from t_ids where name = 'single')::text);
select pg_temp.as_admin();
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p4'), (select r ->> 'current_hash' from t_rev where name = 'p4'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p4'),
    (select r -> 'proposed' from t_rev where name = 'p4'), true, false));
select pg_temp.expect('The new spot is one of A''s single locations; the list name is fixed',
  (select string_agg(name, ', ' order by name) from public.places where user_id = pg_temp.a() and folder_id is null), 'Kiosk, Lone tree, New spot');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B cannot see A''s scopes', public.snr_my_scopes()::text, '{}');
select pg_temp.fails('The browser cannot read snr_scopes', 'select * from public.snr_scopes');
select pg_temp.as_admin();

-- ---------- 7. A district folder ----------
insert into t_ids select 'akkar', public.snr_scope_id(pg_temp.a(), 'district:Akkar');
insert into t_ids select 'tr_akkar', (pg_temp.ok('A sends the Akkar district folder',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'folder', (select id from t_ids where name = 'akkar'), null)) ->> 'id')::uuid;
select pg_temp.expect('It holds every Akkar place of A, whatever its folder',
  (select jsonb_array_length(snapshot -> 'children' -> 'places')::text || '/' || (snapshot -> 'fields' ->> 'name')
   from public.snr_transfers where id = (select id from t_ids where name = 'tr_akkar')),
  (select count(*)::text from public.places where user_id = pg_temp.a() and district = 'Akkar') || '/Akkar');
insert into t_ids select 'b_akkar', (pg_temp.ok('B accepts',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_akkar'), true, null, false)) ->> 'item_id')::uuid;
insert into public.places (user_id, folder_id, name, district) values
  (pg_temp.b(), (select id from t_ids where name = 'b_akkar'), 'Elsewhere', 'Batroun');
insert into t_ids select 'link_akkar', id from public.snr_links where b_item = (select id from t_ids where name = 'b_akkar');
insert into t_ids select 'p5', (pg_temp.ok('B sends a place (with another district)',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link_akkar'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p5', public.snr_review((select id from t_ids where name = 'p5'));
select pg_temp.as_admin();
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p5'), (select r ->> 'current_hash' from t_rev where name = 'p5'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p5'),
    (select r -> 'proposed' from t_rev where name = 'p5'), true, false));
select pg_temp.expect('The new place stays in the district folder (district kept), without a folder',
  (select district || '/' || coalesce(folder_id::text, 'none') from public.places where user_id = pg_temp.a() and name = 'Elsewhere'),
  'Akkar/none');

-- ---------- 8. A notes book (pages and notes) ----------
insert into public.books (id, user_id, title, color, position) values (pg_temp.bk(), pg_temp.a(), 'Trip', '#000000', 0);
insert into public.pages (id, user_id, book_id, title, position) values
  (pg_temp.pg1(), pg_temp.a(), pg_temp.bk(), 'Day 1', 0), (pg_temp.pg2(), pg_temp.a(), pg_temp.bk(), 'Day 2', 1);
insert into public.bubbles (user_id, page_id, type, content, position) values
  (pg_temp.a(), pg_temp.pg1(), 'text', 'Breakfast', 0),
  (pg_temp.a(), pg_temp.pg1(), 'task', 'Buy fuel', 1),
  (pg_temp.a(), pg_temp.pg2(), 'reminder', 'Call the hotel', 0);
insert into public.task_details (bubble_id, is_done) select id, false from public.bubbles where content = 'Buy fuel' and user_id = pg_temp.a();
insert into public.reminder_details (bubble_id, remind_at, is_sent)
  select id, now() + interval '2 days', false from public.bubbles where content = 'Call the hotel' and user_id = pg_temp.a();

insert into t_ids select 'tr_book', (pg_temp.ok('A sends the book',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'book', pg_temp.bk(), null)) ->> 'id')::uuid;
select pg_temp.expect('The book snapshot: 2 pages, 3 notes, each note on one of the pages, no row ids',
  (select jsonb_array_length(snapshot -> 'children' -> 'pages')::text || '/' || jsonb_array_length(snapshot -> 'children' -> 'bubbles')::text
     || '/' || (select count(*) from jsonb_array_elements(snapshot -> 'children' -> 'bubbles') b
                where exists (select 1 from jsonb_array_elements(snapshot -> 'children' -> 'pages') p where p ->> 'k' = b ->> 'page'))::text
     || '/' || (snapshot::text ~ '(a3000000|f3000000|user_id)')::text
   from public.snr_transfers where id = (select id from t_ids where name = 'tr_book')), '2/3/3/false');
insert into t_ids select 'b_book', (pg_temp.ok('B accepts (reminders off)',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_book'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B has a new book with both pages and all notes on the right pages',
  (select string_agg(pg.title || ':' || b.content, ', ' order by pg.title, b.content)
   from public.bubbles b join public.pages pg on pg.id = b.page_id where pg.book_id = (select id from t_ids where name = 'b_book')),
  'Day 1:Breakfast, Day 1:Buy fuel, Day 2:Call the hotel');
select pg_temp.expect('B''s copied reminder is off',
  (select rd.is_sent::text from public.reminder_details rd join public.bubbles b on b.id = rd.bubble_id
   where b.user_id = pg_temp.b() and b.content = 'Call the hotel'), 'true');
select pg_temp.expect('B''s book is linked, nothing changed',
  (select (public.snr_hash(public.snr_keyed(l.id, 'b', public.snr_local('book', l.b_item, pg_temp.b()), false)) = l.agreed_hash)::text
   from public.snr_links l where l.b_item = (select id from t_ids where name = 'b_book')), 'true');

-- B: renames Day 1, moves "Buy fuel" to Day 2, adds a page "Day 3" with a note, deletes nothing yet
insert into t_ids select 'b_day1', id from public.pages where book_id = (select id from t_ids where name = 'b_book') and title = 'Day 1';
insert into t_ids select 'b_day2', id from public.pages where book_id = (select id from t_ids where name = 'b_book') and title = 'Day 2';
update public.pages set title = 'Day one' where id = (select id from t_ids where name = 'b_day1');
update public.bubbles set page_id = (select id from t_ids where name = 'b_day2')
  where user_id = pg_temp.b() and content = 'Buy fuel';
insert into t_ids select 'b_day3', gen_random_uuid();
insert into public.pages (id, user_id, book_id, title, position)
  values ((select id from t_ids where name = 'b_day3'), pg_temp.b(), (select id from t_ids where name = 'b_book'), 'Day 3', 2);
insert into public.bubbles (user_id, page_id, type, content, position)
  values (pg_temp.b(), (select id from t_ids where name = 'b_day3'), 'text', 'Fly home', 0);
insert into t_ids select 'link_book', id from public.snr_links where b_item = (select id from t_ids where name = 'b_book');
insert into t_ids select 'p6', (pg_temp.ok('B sends the book changes',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link_book'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p6', public.snr_review((select id from t_ids where name = 'p6'));
select pg_temp.as_admin();
select pg_temp.expect('Review: the moved note keeps its key and points at the other page''s key',
  (select count(*) from t_rev, jsonb_array_elements(r -> 'proposed' -> 'children' -> 'bubbles') p,
          jsonb_array_elements(r -> 'base' -> 'children' -> 'bubbles') b
   where name = 'p6' and p ->> 'k' = b ->> 'k' and p ->> 'content' = 'Buy fuel' and p ->> 'page' <> b ->> 'page')::text, '1');
select pg_temp.code('A note on a page that isn''t there is refused',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p6'), (select r ->> 'current_hash' from t_rev where name = 'p6'),
    'selected', array['x'],
    (select jsonb_set(r -> 'current', '{children,bubbles}', '[{"k":"x","page":"nope","type":"text","content":"Hi"}]') from t_rev where name = 'p6'),
    (select r -> 'base' from t_rev where name = 'p6'), false, false), 'bad_snapshot');
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p6'), (select r ->> 'current_hash' from t_rev where name = 'p6'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p6'),
    (select r -> 'proposed' from t_rev where name = 'p6'), true, false));
select pg_temp.expect('A''s book: renamed page, moved note (same row), new page with its note',
  (select string_agg(pg.title || ':' || b.content, ', ' order by pg.position, b.content)
   from public.bubbles b join public.pages pg on pg.id = b.page_id where pg.book_id = pg_temp.bk()),
  'Day one:Breakfast, Day 2:Buy fuel, Day 2:Call the hotel, Day 3:Fly home');
select pg_temp.expect('Existing pages kept their ids', (select string_agg(title, ',' order by position) from public.pages
  where id in (pg_temp.pg1(), pg_temp.pg2())), 'Day one,Day 2');
select pg_temp.expect('A''s own reminder kept its delivery state (time unchanged)',
  (select rd.is_sent::text from public.reminder_details rd join public.bubbles b on b.id = rd.bubble_id
   where b.user_id = pg_temp.a() and b.content = 'Call the hotel'), 'false');

-- B deletes a page (and so its notes); A accepts all: the page and its notes go
delete from public.pages where id = (select id from t_ids where name = 'b_day1');
insert into t_ids select 'p7', (pg_temp.ok('B sends a removed page',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link_book'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p7', public.snr_review((select id from t_ids where name = 'p7'));
select pg_temp.as_admin();
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p7'), (select r ->> 'current_hash' from t_rev where name = 'p7'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p7'),
    (select r -> 'proposed' from t_rev where name = 'p7'), true, false));
select pg_temp.expect('Day one and its note are gone from A''s book',
  (select string_agg(title, ',' order by position) from public.pages where book_id = pg_temp.bk()) || '/' ||
  (select count(*) from public.bubbles where content = 'Breakfast' and user_id = pg_temp.a())::text, 'Day 2,Day 3/0');
select pg_temp.as_user(pg_temp.a());
create temp table t_bh as select public.snr_history('book', pg_temp.bk()) as h;
select pg_temp.as_admin();
select pg_temp.ok('A restores the book from before',
  public.snr_restore(pg_temp.a(), ((select h -> 'versions' -> 0 ->> 'id' from t_bh))::uuid, (select h ->> 'current_hash' from t_bh)));
select pg_temp.expect('Restore brings back the page and its note',
  (select string_agg(pg.title || ':' || b.content, ', ' order by pg.position, b.content)
   from public.bubbles b join public.pages pg on pg.id = b.page_id where pg.book_id = pg_temp.bk()),
  'Day one:Breakfast, Day 2:Buy fuel, Day 2:Call the hotel, Day 3:Fly home');

-- ---------- 9. A saved map (stops paired one to one) ----------
insert into public.saved_maps (id, user_id, name, mode, origin, stops) values
  ('f3000000-0000-4000-8000-0000000000aa', pg_temp.a(), 'Route', 'off', '{"lat":1,"lng":2}',
   '[{"id":"s1","lat":33.1,"lng":35.1,"label":"One","itemKey":"place:x"},{"id":"s2","lat":33.2,"lng":35.2,"label":"Two"}]');
insert into t_ids select 'tr_map', (pg_temp.ok('A sends the map',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'saved_map', 'f3000000-0000-4000-8000-0000000000aa', null)) ->> 'id')::uuid;
insert into t_ids select 'b_map', (pg_temp.ok('B accepts',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_map'), true, null, false)) ->> 'item_id')::uuid;
update public.saved_maps set stops = stops || '[{"id":"s3","lat":33.3,"lng":35.3,"label":"Three"}]'::jsonb,
  name = 'Route v2' where id = (select id from t_ids where name = 'b_map');
insert into t_ids select 'link_map', id from public.snr_links where b_item = (select id from t_ids where name = 'b_map');
insert into t_ids select 'p8', (pg_temp.ok('B sends a new stop',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link_map'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
insert into t_rev select 'p8', public.snr_review((select id from t_ids where name = 'p8'));
select pg_temp.as_admin();
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p8'), (select r ->> 'current_hash' from t_rev where name = 'p8'),
    'selected', array['all'], (select pg_temp.merge_all(r) from t_rev where name = 'p8'),
    (select r -> 'proposed' from t_rev where name = 'p8'), true, false));
select pg_temp.expect('A''s map: new name, 3 stops, the first still linked to A''s place, origin kept',
  (select name || '/' || jsonb_array_length(stops)::text || '/' || (stops -> 0 ->> 'itemKey') || '/' || (origin ->> 'lat')
   from public.saved_maps where id = 'f3000000-0000-4000-8000-0000000000aa'), 'Route v2/3/place:x/1');

-- ---------- 10. Deleting a copy ends the link; the other copy stays ----------
delete from public.folders where id = (select id from t_ids where name = 'f2');
select pg_temp.expect('The folder link ended',
  (select end_reason from public.snr_links where id = (select id from t_ids where name = 'link')), 'deleted');
select pg_temp.expect('A''s F1 is still there', (select count(*) from public.places where folder_id = pg_temp.f1())::text, '7');
delete from public.books where id = (select id from t_ids where name = 'b_book');
select pg_temp.expect('The book link ended',
  (select end_reason from public.snr_links where id = (select id from t_ids where name = 'link_book')), 'deleted');

do $$ begin raise notice 'ALL SEND AND REVIEW CONTAINER CHECKS PASSED'; end $$;
rollback;
