-- =====================================================================
-- Checks for Send & review on single items (transfers, links, proposals, apply, history,
-- limits, blocks, expiry, "Open as user"), with an email person as the test item.
-- The main scenario (a whole folder, a book, a map) is in send_and_review_containers.sql.
-- Run in the Supabase SQL editor AFTER 20270103090000_send_and_review.sql (and, if you
-- ran it, 20270104090000_send_and_review_containers.sql: these checks pass either way).
-- One transaction, rolled back at the end: it creates throwaway accounts
-- (@example.invalid) and leaves nothing behind. Every check prints "ok ...";
-- the first failure stops with "FAIL ...".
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

-- ids
create function pg_temp.a() returns uuid language sql as $$ select 'a2000000-0000-4000-8000-0000000000a2'::uuid $$;
create function pg_temp.b() returns uuid language sql as $$ select 'b2000000-0000-4000-8000-0000000000b2'::uuid $$;
create function pg_temp.c() returns uuid language sql as $$ select 'c2000000-0000-4000-8000-0000000000c2'::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select 'd2000000-0000-4000-8000-0000000000d2'::uuid $$;
create function pg_temp.tony() returns uuid language sql as $$ select 'e2000000-0000-4000-8000-000000000001'::uuid $$;

-- the email addresses of a person, sorted, as text
create function pg_temp.emails(p uuid) returns text language sql as $$
  select string_agg(email || coalesce('(' || label || ')', ''), ', ' order by email) from public.email_addresses where person_id = p
$$;

insert into auth.users (id, email) values
  (pg_temp.a(), 'snr-test-a@example.invalid'),
  (pg_temp.b(), 'snr-test-b@example.invalid'),
  (pg_temp.c(), 'snr-test-c@example.invalid'),
  (pg_temp.s(), 'snr-test-s@example.invalid');
update public.profiles set display_name = 'Test ' || upper(substr(email, 10, 1)) where email like 'snr-test-%@example.invalid';
update public.profiles set role = 'super_admin' where user_id = pg_temp.s();
-- A and B are connected; C is connected to nobody
insert into public.connections (user_a, user_b) values (least(pg_temp.a(), pg_temp.b()), greatest(pg_temp.a(), pg_temp.b()));

insert into public.email_people (id, user_id, name, description) values (pg_temp.tony(), pg_temp.a(), 'Tony', 'Supplier');
insert into public.email_addresses (user_id, person_id, email, label) values
  (pg_temp.a(), pg_temp.tony(), 'tony@one.example', 'work'),
  (pg_temp.a(), pg_temp.tony(), 'tony@two.example', null),
  (pg_temp.a(), pg_temp.tony(), 'tony@three.example', 'home');

-- ---------- 1. Who can send ----------
select pg_temp.code('A cannot send to C (not connected)',
  public.snr_send(pg_temp.a(), pg_temp.c(), 'email_person', pg_temp.tony(), null), 'cannot_send');
select pg_temp.code('C cannot send A''s item',
  public.snr_send(pg_temp.c(), pg_temp.a(), 'email_person', pg_temp.tony(), null), 'cannot_send');
select pg_temp.code('B cannot send A''s item to A',
  public.snr_send(pg_temp.b(), pg_temp.a(), 'email_person', pg_temp.tony(), null), 'not_found');
select pg_temp.code('Unknown kind',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'profiles', pg_temp.tony(), null), 'bad_kind');

select pg_temp.as_user(pg_temp.a());
select pg_temp.fails('The browser cannot call snr_send',
  format($q$select public.snr_send(%L, %L, 'email_person', %L, null)$q$, pg_temp.a(), pg_temp.b(), pg_temp.tony()));
select pg_temp.fails('The browser cannot read snr_transfers', 'select * from public.snr_transfers');
select pg_temp.fails('The browser cannot insert into snr_transfers',
  format($q$insert into public.snr_transfers (sender_id, recipient_id, kind, item_id, snapshot) values (%L, %L, 'place', %L, '{}')$q$,
         pg_temp.a(), pg_temp.b(), pg_temp.tony()));
select pg_temp.as_admin();

create temp table t_ids (name text primary key, id uuid);
grant all on t_ids to authenticated;
insert into t_ids select 'transfer', (pg_temp.ok('A sends Tony to B with a message',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'email_person', pg_temp.tony(), 'Here is Tony')) ->> 'id')::uuid;
select pg_temp.code('Sending the same item again while pending',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'email_person', pg_temp.tony(), null), 'already_sent');
select pg_temp.expect('The snapshot carries no row ids or owners',
  ((select snapshot::text from public.snr_transfers where id = (select id from t_ids where name = 'transfer'))
    ~ '(a2000000|e2000000|user_id)')::text, 'false');

-- ---------- 2. Inbox visibility ----------
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees it in Received', jsonb_array_length(public.snr_overview() -> 'received')::text, '1');
select pg_temp.expect('B''s badge', public.snr_badge()::text, '1');
select pg_temp.expect('B can preview it', public.snr_transfer((select id from t_ids where name = 'transfer')) ->> 'kind', 'email_person');
select pg_temp.as_user(pg_temp.c());
select pg_temp.expect('C sees nothing', jsonb_array_length(public.snr_overview() -> 'received')::text, '0');
select pg_temp.expect('C cannot preview it', coalesce(public.snr_transfer((select id from t_ids where name = 'transfer'))::text, 'null'), 'null');
select pg_temp.as_user(pg_temp.s());
select pg_temp.expect('The super admin sees nothing', jsonb_array_length(public.snr_overview() -> 'received')::text
  || jsonb_array_length(public.snr_overview() -> 'sent')::text, '00');
select pg_temp.expect('The super admin cannot preview it',
  coalesce(public.snr_transfer((select id from t_ids where name = 'transfer'))::text, 'null'), 'null');
select pg_temp.as_admin();

-- ---------- 3. Accept: an independent copy ----------
select pg_temp.code('C cannot accept B''s transfer',
  public.snr_answer_transfer(pg_temp.c(), (select id from t_ids where name = 'transfer'), true, null, false), 'not_found');
insert into t_ids select 'b_tony', (pg_temp.ok('B accepts',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'transfer'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.code('Replaying the accept does nothing',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'transfer'), true, null, false), 'not_pending');
select pg_temp.expect('B owns a new copy with the 3 addresses',
  (select count(*) from public.email_people where user_id = pg_temp.b())::text || '/' ||
  (select count(*) from public.email_addresses where user_id = pg_temp.b() and person_id = (select id from t_ids where name = 'b_tony'))::text,
  '1/3');
select pg_temp.expect('B''s copy has a new id', ((select id from t_ids where name = 'b_tony') <> pg_temp.tony())::text, 'true');
select pg_temp.expect('Only one copy (replay made none)', (select count(*) from public.email_people where name = 'Tony')::text, '2');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('Through RLS B sees only their own Tony', (select count(*) from public.email_people)::text, '1');
select pg_temp.expect('B: linked, nothing changed yet',
  (select (x ->> 'changed') || '/' || (x ->> 'peer_name') from jsonb_array_elements(public.snr_my_links('email_person')) x), 'false/Test A');
select pg_temp.as_user(pg_temp.a());
select pg_temp.expect('A: linked too', jsonb_array_length(public.snr_my_links('email_person'))::text, '1');
select pg_temp.as_admin();

-- ---------- 4. B edits and sends changes ----------
update public.email_addresses set email = 'tony@two-new.example'
where person_id = (select id from t_ids where name = 'b_tony') and email = 'tony@two.example';
insert into public.email_addresses (user_id, person_id, email, label)
values (pg_temp.b(), (select id from t_ids where name = 'b_tony'), 'tony@four.example', 'new');
select pg_temp.expect('A''s item is untouched by B''s edits', pg_temp.emails(pg_temp.tony()),
  'tony@one.example(work), tony@three.example(home), tony@two.example');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B: changed since the last exchange',
  (select x ->> 'changed' from jsonb_array_elements(public.snr_my_links('email_person')) x), 'true');
select pg_temp.as_admin();

insert into t_ids select 'link', id from public.snr_links where b_item = (select id from t_ids where name = 'b_tony');
select pg_temp.code('C cannot propose on the link',
  public.snr_propose(pg_temp.c(), (select id from t_ids where name = 'link'), null), 'not_found');
insert into t_ids select 'p1', (pg_temp.ok('B sends the changes to A',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), 'Fixed one, added one')) ->> 'id')::uuid;

-- ---------- 5. A reviews: accept only the new address ----------
select pg_temp.as_user(pg_temp.a());
create temp table t_rev as select public.snr_review((select id from t_ids where name = 'p1')) as r;
select pg_temp.as_admin();
select pg_temp.expect('Review: no conflict', (select r ->> 'conflict' from t_rev), 'false');
select pg_temp.expect('Review: base 3, proposed 4, mine 3',
  (select jsonb_array_length(r -> 'base' -> 'children' -> 'addresses')::text || '/' ||
          jsonb_array_length(r -> 'proposed' -> 'children' -> 'addresses')::text || '/' ||
          jsonb_array_length(r -> 'current' -> 'children' -> 'addresses')::text from t_rev), '3/4/3');
select pg_temp.as_user(pg_temp.c());
select pg_temp.expect('C cannot open the review', coalesce(public.snr_review((select id from t_ids where name = 'p1'))::text, 'null'), 'null');
select pg_temp.as_admin();

-- the added address = proposed child whose key isn't in the base
create temp table t_new as
  select e from t_rev, jsonb_array_elements(r -> 'proposed' -> 'children' -> 'addresses') e
  where not exists (select 1 from jsonb_array_elements(r -> 'base' -> 'children' -> 'addresses') b where b ->> 'k' = e ->> 'k');
select pg_temp.expect('Exactly one added address', (select count(*) from t_new)::text, '1');

select pg_temp.code('A stale hash is refused',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), 'not-the-hash', 'selected',
    array['c:addresses:x'],
    (select jsonb_set(r -> 'current', '{children,addresses}', (r -> 'current' -> 'children' -> 'addresses') || (select jsonb_agg(e) from t_new)) from t_rev),
    (select jsonb_set(r -> 'base', '{children,addresses}', (r -> 'base' -> 'children' -> 'addresses') || (select jsonb_agg(e) from t_new)) from t_rev),
    false, false), 'stale');
select pg_temp.code('A crafted merge with a bad email is refused, nothing changes',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev), 'selected',
    array['c:addresses:x'],
    (select jsonb_set(r -> 'current', '{children,addresses}', '[{"k":"x","email":"not an email"}]') from t_rev),
    (select r -> 'base' from t_rev), false, false), 'bad_snapshot');
select pg_temp.expect('Still 3 addresses', (select count(*) from public.email_addresses where person_id = pg_temp.tony())::text, '3');

select pg_temp.ok('A accepts only the new address (with a crafted user_id that must be ignored)',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev), 'selected',
    array['c:addresses:new'],
    (select jsonb_set(jsonb_set(r -> 'current', '{fields,user_id}', to_jsonb(pg_temp.c()::text)),
       '{children,addresses}', (r -> 'current' -> 'children' -> 'addresses')
         || (select jsonb_agg(e || jsonb_build_object('user_id', pg_temp.c(), 'id', gen_random_uuid())) from t_new)) from t_rev),
    (select jsonb_set(r -> 'base', '{children,addresses}', (r -> 'base' -> 'children' -> 'addresses') || (select jsonb_agg(e) from t_new)) from t_rev),
    false, false));
select pg_temp.expect('A has exactly the new address added', pg_temp.emails(pg_temp.tony()),
  'tony@four.example(new), tony@one.example(work), tony@three.example(home), tony@two.example');
select pg_temp.expect('Every row still belongs to its owner',
  (select count(*) from public.email_addresses a join public.email_people p on p.id = a.person_id where a.user_id <> p.user_id)::text
  || '/' || (select count(*) from public.email_addresses where user_id = pg_temp.c())::text, '0/0');
select pg_temp.expect('B keeps all of B''s edits', pg_temp.emails((select id from t_ids where name = 'b_tony')),
  'tony@four.example(new), tony@one.example(work), tony@three.example(home), tony@two-new.example');
select pg_temp.expect('Proposal: partially accepted',
  (select status from public.snr_proposals where id = (select id from t_ids where name = 'p1')), 'partially_accepted');
select pg_temp.code('Replaying the apply does nothing',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p1'), (select r ->> 'current_hash' from t_rev), 'all',
    null, null, null, false, false), 'not_pending');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees the result in Sent',
  (select x ->> 'status' from jsonb_array_elements(public.snr_overview() -> 'sent') x where x ->> 'type' = 'proposal'),
  'partially_accepted');
select pg_temp.expect('B still has a change A didn''t take',
  (select x ->> 'changed' from jsonb_array_elements(public.snr_my_links('email_person')) x), 'true');
select pg_temp.as_user(pg_temp.a());
select pg_temp.expect('A: nothing of A''s own to send',
  (select x ->> 'changed' from jsonb_array_elements(public.snr_my_links('email_person')) x), 'false');
select pg_temp.expect('A has one history entry', jsonb_array_length(public.snr_history('email_person', pg_temp.tony()) -> 'versions')::text, '1');
select pg_temp.expect('A''s item shows as having history',
  (public.snr_history_items('email_person') ->> pg_temp.tony()::text), '1');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees no history of A''s', public.snr_history_items('email_person')::text, '{}');
select pg_temp.expect('B cannot read A''s history', coalesce(public.snr_history('email_person', pg_temp.tony())::text, 'null'), 'null');
select pg_temp.as_admin();

-- ---------- 6. Reject with a reason ----------
insert into t_ids select 'p2', (pg_temp.ok('B sends again',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), 'Please take the fix')) ->> 'id')::uuid;
select pg_temp.code('B cannot reject their own proposal',
  public.snr_reject(pg_temp.b(), (select id from t_ids where name = 'p2'), 'x'), 'not_found');
select pg_temp.ok('A rejects with a reason', public.snr_reject(pg_temp.a(), (select id from t_ids where name = 'p2'), 'Two is still right'));
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B sees the reason',
  (select x ->> 'status' || ': ' || (x ->> 'decision_note') from jsonb_array_elements(public.snr_overview() -> 'sent') x
   where x ->> 'id' = (select id::text from t_ids where name = 'p2')), 'rejected: Two is still right');
select pg_temp.as_admin();
select pg_temp.expect('Both versions stay different',
  (pg_temp.emails(pg_temp.tony()) <> pg_temp.emails((select id from t_ids where name = 'b_tony')))::text, 'true');

-- ---------- 7. Conflict and stale tab ----------
insert into t_ids select 'p3', (pg_temp.ok('B sends again',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.a());
create temp table t_rev3 as select public.snr_review((select id from t_ids where name = 'p3')) as r;
select pg_temp.as_admin();
update public.email_addresses set label = 'office' where person_id = pg_temp.tony() and email = 'tony@one.example';
select pg_temp.as_user(pg_temp.a());
select pg_temp.expect('A changed the item since: the review shows a conflict',
  public.snr_review((select id from t_ids where name = 'p3')) ->> 'conflict', 'true');
select pg_temp.as_admin();
select pg_temp.code('The tab opened before the edit cannot overwrite',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p3'), (select r ->> 'current_hash' from t_rev3), 'all',
    null, null, null, false, false), 'stale');

-- ---------- 8. Accept all, history, restore ----------
select pg_temp.as_user(pg_temp.a());
create temp table t_rev3b as select public.snr_review((select id from t_ids where name = 'p3')) as r;
select pg_temp.as_admin();
select pg_temp.ok('A accepts all',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p3'), (select r ->> 'current_hash' from t_rev3b), 'all',
    null, null, null, false, false));
select pg_temp.expect('A''s item is now exactly B''s version', pg_temp.emails(pg_temp.tony()),
  pg_temp.emails((select id from t_ids where name = 'b_tony')));
select pg_temp.expect('Same item, same id', (select count(*) from public.email_people where id = pg_temp.tony())::text, '1');
select pg_temp.as_user(pg_temp.a());
create temp table t_hist as select public.snr_history('email_person', pg_temp.tony()) as h;
select pg_temp.as_admin();
select pg_temp.expect('Two history entries now', (select jsonb_array_length(h -> 'versions')::text from t_hist), '2');
select pg_temp.code('Restore with a stale hash is refused',
  public.snr_restore(pg_temp.a(), (select (h -> 'versions' -> 0 ->> 'id')::uuid from t_hist), 'old'), 'stale');
select pg_temp.code('B cannot restore A''s version',
  public.snr_restore(pg_temp.b(), (select (h -> 'versions' -> 0 ->> 'id')::uuid from t_hist), (select h ->> 'current_hash' from t_hist)), 'not_found');
select pg_temp.ok('A restores the version from before "accept all"',
  public.snr_restore(pg_temp.a(), (select (h -> 'versions' -> 0 ->> 'id')::uuid from t_hist), (select h ->> 'current_hash' from t_hist)));
select pg_temp.expect('Restored', pg_temp.emails(pg_temp.tony()),
  'tony@four.example(new), tony@one.example(office), tony@three.example(home), tony@two.example');
select pg_temp.expect('The restore is itself recorded (the replaced version is kept)',
  (select count(*) from public.snr_versions where item_id = pg_temp.tony() and reason = 'before_restore')::text, '1');
select pg_temp.expect('The restore is in the audit log',
  (select count(*) from public.sharing_events where actor_id = pg_temp.a() and action = 'snr.restore')::text, '1');

-- ---------- 9. Expired and withdrawn ----------
select pg_temp.code('After "accept all" there is nothing new to send',
  public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null), 'no_changes');
update public.email_people set phone = '+9613999999' where id = (select id from t_ids where name = 'b_tony');
insert into t_ids select 'p4', (pg_temp.ok('B sends again', public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
update public.snr_proposals set expires_at = now() - interval '1 minute' where id = (select id from t_ids where name = 'p4');
select pg_temp.code('An expired proposal cannot be applied',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p4'), 'x', 'all', null, null, null, false, false), 'expired');
insert into t_ids select 'p5', (pg_temp.ok('B sends again', public.snr_propose(pg_temp.b(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
select pg_temp.ok('B withdraws it', public.snr_withdraw_proposal(pg_temp.b(), (select id from t_ids where name = 'p5')));
select pg_temp.code('A withdrawn proposal cannot be applied',
  public.snr_apply(pg_temp.a(), (select id from t_ids where name = 'p5'), 'x', 'all', null, null, null, false, false), 'not_pending');

-- ---------- 10. Symmetric: A sends changes to B ----------
update public.email_people set description = 'Main supplier' where id = pg_temp.tony();
insert into t_ids select 'p6', (pg_temp.ok('A sends changes to B''s copy', public.snr_propose(pg_temp.a(), (select id from t_ids where name = 'link'), null)) ->> 'id')::uuid;
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('B has a proposal to review', jsonb_array_length(public.snr_overview() -> 'proposals')::text, '1');
select pg_temp.as_admin();

-- ---------- 11. Unlink ----------
select pg_temp.code('C cannot unlink', public.snr_unlink(pg_temp.c(), (select id from t_ids where name = 'link')), 'not_found');
select pg_temp.ok('B unlinks', public.snr_unlink(pg_temp.b(), (select id from t_ids where name = 'link')));
select pg_temp.expect('The pending proposal is cancelled with a message',
  (select status || ': ' || decision_note from public.snr_proposals where id = (select id from t_ids where name = 'p6')),
  'cancelled: The copies were unlinked.');
select pg_temp.code('No more proposals on it', public.snr_propose(pg_temp.a(), (select id from t_ids where name = 'link'), null), 'not_found');
select pg_temp.expect('Both items still exist',
  (select count(*) from public.email_people where id in (pg_temp.tony(), (select id from t_ids where name = 'b_tony')))::text, '2');

-- ---------- 12. Delete ends the link and keeps the other copy ----------
insert into public.hot_locations (id, user_id, name, latitude, longitude, accuracy_m)
values ('e2000000-0000-4000-8000-000000000002', pg_temp.a(), 'Spot', 34.1, 35.6, 12);
insert into t_ids select 'tr_spot', (pg_temp.ok('A sends a hot location',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'hot_location', 'e2000000-0000-4000-8000-000000000002', null)) ->> 'id')::uuid;
insert into t_ids select 'b_spot', (pg_temp.ok('B accepts',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_spot'), true, null, false)) ->> 'item_id')::uuid;
update public.hot_locations set name = 'Spot!' where id = (select id from t_ids where name = 'b_spot');
insert into t_ids select 'p7', (pg_temp.ok('B proposes', public.snr_propose(pg_temp.b(),
  (select id from public.snr_links where b_item = (select id from t_ids where name = 'b_spot')), null)) ->> 'id')::uuid;
delete from public.hot_locations where id = (select id from t_ids where name = 'b_spot');
select pg_temp.expect('Deleting B''s copy ends the link',
  (select end_reason from public.snr_links where b_item = (select id from t_ids where name = 'b_spot')), 'deleted');
select pg_temp.expect('and cancels its proposal',
  (select status from public.snr_proposals where id = (select id from t_ids where name = 'p7')), 'cancelled');
select pg_temp.expect('A''s location is untouched',
  (select name from public.hot_locations where id = 'e2000000-0000-4000-8000-000000000002'), 'Spot');

-- ---------- 13. Places go where the recipient says ----------
insert into public.folders (id, user_id, name) values
  ('fa200000-0000-4000-8000-000000000001', pg_temp.a(), 'A folder'),
  ('fb200000-0000-4000-8000-000000000001', pg_temp.b(), 'B folder');
insert into public.places (id, user_id, folder_id, name, district, cadaster, phone, latitude, longitude)
values ('e2000000-0000-4000-8000-000000000003', pg_temp.a(), 'fa200000-0000-4000-8000-000000000001', 'Shop', 'Zgharta', 'Ehden', '+9613123456', 34.3, 35.9);
insert into t_ids select 'tr_place', (pg_temp.ok('A sends a place',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'place', 'e2000000-0000-4000-8000-000000000003', null)) ->> 'id')::uuid;
select pg_temp.code('B cannot put it in A''s folder',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_place'), true, 'fa200000-0000-4000-8000-000000000001', false), 'bad_snapshot');
select pg_temp.expect('Nothing was half-created', (select count(*) from public.places where user_id = pg_temp.b())::text, '0');
select pg_temp.ok('B accepts into B''s folder',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_place'), true, 'fb200000-0000-4000-8000-000000000001', false));
select pg_temp.expect('B''s place', (select name || '/' || cadaster || '/' || phone from public.places
  where user_id = pg_temp.b() and folder_id = 'fb200000-0000-4000-8000-000000000001'), 'Shop/Ehden/+9613123456');

-- ---------- 14. Reminders reach only the copy's owner ----------
insert into public.books (id, user_id, title) values ('e2000000-0000-4000-8000-0000000000b0', pg_temp.a(), 'A book');
insert into public.pages (id, user_id, book_id, title) values ('e2000000-0000-4000-8000-0000000000c0', pg_temp.a(), 'e2000000-0000-4000-8000-0000000000b0', 'Plan');
insert into public.bubbles (id, user_id, page_id, type, content, position) values
  ('e2000000-0000-4000-8000-0000000000d1', pg_temp.a(), 'e2000000-0000-4000-8000-0000000000c0', 'reminder', 'Call Tony', 0),
  ('e2000000-0000-4000-8000-0000000000d2', pg_temp.a(), 'e2000000-0000-4000-8000-0000000000c0', 'task', 'Buy', 1);
insert into public.reminder_details (bubble_id, user_id, remind_at, is_sent)
values ('e2000000-0000-4000-8000-0000000000d1', pg_temp.a(), now() + interval '2 days', false);
insert into public.task_details (bubble_id, user_id, is_done) values ('e2000000-0000-4000-8000-0000000000d2', pg_temp.a(), true);
insert into t_ids select 'tr_page', (pg_temp.ok('A sends a notes page',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'page', 'e2000000-0000-4000-8000-0000000000c0', null)) ->> 'id')::uuid;
select pg_temp.expect('The snapshot has no delivery state',
  ((select snapshot::text from public.snr_transfers where id = (select id from t_ids where name = 'tr_page')) like '%is_sent%')::text, 'false');
insert into t_ids select 'b_page', (pg_temp.ok('B accepts without turning reminders on',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_page'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B''s copy: reminder off, owned by B, task done kept',
  (select rd.is_sent::text || '/' || (rd.user_id = pg_temp.b())::text
   from public.reminder_details rd join public.bubbles b on b.id = rd.bubble_id
   where b.page_id = (select id from t_ids where name = 'b_page'))
  || '/' || (select t.is_done::text from public.task_details t join public.bubbles b on b.id = t.bubble_id
             where b.page_id = (select id from t_ids where name = 'b_page')),
  'true/true/true');
select pg_temp.expect('It went into a "Received" book of B''s',
  (select b.title || '/' || (b.user_id = pg_temp.b())::text from public.pages p join public.books b on b.id = p.book_id
   where p.id = (select id from t_ids where name = 'b_page')), 'Received/true');
select pg_temp.expect('A''s reminder is unchanged',
  (select is_sent::text || '/' || (user_id = pg_temp.a())::text from public.reminder_details
   where bubble_id = 'e2000000-0000-4000-8000-0000000000d1'), 'false/true');
insert into public.connections (user_a, user_b) values (least(pg_temp.a(), pg_temp.c()), greatest(pg_temp.a(), pg_temp.c()));
insert into t_ids select 'tr_page_c', (pg_temp.ok('A sends the page to C',
  public.snr_send(pg_temp.a(), pg_temp.c(), 'page', 'e2000000-0000-4000-8000-0000000000c0', null)) ->> 'id')::uuid;
insert into t_ids select 'c_page', (pg_temp.ok('C accepts and turns reminders on',
  public.snr_answer_transfer(pg_temp.c(), (select id from t_ids where name = 'tr_page_c'), true, null, true)) ->> 'item_id')::uuid;
select pg_temp.expect('C''s reminder is armed and only C''s',
  (select rd.is_sent::text || '/' || (rd.user_id = pg_temp.c())::text || '/' || (b.user_id = pg_temp.c())::text
   from public.reminder_details rd join public.bubbles b on b.id = rd.bubble_id
   where b.page_id = (select id from t_ids where name = 'c_page')), 'false/true/true');
select pg_temp.expect('Due reminders point at each owner''s own note',
  (select count(*) from public.reminder_details rd join public.bubbles b on b.id = rd.bubble_id where rd.user_id <> b.user_id)::text, '0');

-- ---------- 15. Saved maps: no origin, no links to A's places ----------
insert into public.saved_maps (id, user_id, name, mode, origin, stops) values
  ('e2000000-0000-4000-8000-0000000000e1', pg_temp.a(), 'Route', 'origin', '{"lat": 34, "lng": 35, "acc": 5, "at": 1}',
   '[{"id": "s1", "lat": 34.1, "lng": 35.1, "label": "One", "itemKey": "places:e2000000-0000-4000-8000-000000000003"},
     {"id": "s2", "lat": 34.2, "lng": 35.2, "label": ""}]');
insert into t_ids select 'tr_map', (pg_temp.ok('A sends a map',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'saved_map', 'e2000000-0000-4000-8000-0000000000e1', null)) ->> 'id')::uuid;
select pg_temp.expect('The map snapshot has no origin or place links',
  (select (snapshot::text ~ '(itemKey|"acc"|places:)') or (snapshot -> 'fields') ? 'origin'
   from public.snr_transfers where id = (select id from t_ids where name = 'tr_map'))::text, 'false');
insert into t_ids select 'b_map', (pg_temp.ok('B accepts the map',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_map'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B''s map: 2 stops in order, no origin',
  (select jsonb_array_length(stops)::text || '/' || (stops -> 0 ->> 'label') || '/' || coalesce(origin::text, 'none')
   from public.saved_maps where id = (select id from t_ids where name = 'b_map')), '2/One/none');

-- ---------- 16. Contacts ----------
insert into public.contacts (id, user_id, name, is_favorite) values ('e2000000-0000-4000-8000-0000000000f1', pg_temp.a(), 'Sara', true);
insert into public.contact_phones (user_id, contact_id, number_e164) values (pg_temp.a(), 'e2000000-0000-4000-8000-0000000000f1', '+9613000000');
insert into t_ids select 'tr_contact', (pg_temp.ok('A sends a contact',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'contact', 'e2000000-0000-4000-8000-0000000000f1', null)) ->> 'id')::uuid;
insert into t_ids select 'b_contact', (pg_temp.ok('B accepts it',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_contact'), true, null, false)) ->> 'item_id')::uuid;
select pg_temp.expect('B''s contact: phone copied, favourite not',
  (select c.is_favorite::text || '/' || p.number_e164 from public.contacts c join public.contact_phones p on p.contact_id = c.id
   where c.id = (select id from t_ids where name = 'b_contact')), 'false/+9613000000');

-- ---------- 17. Block, receive off, disabled ----------
select pg_temp.ok('B blocks A', public.snr_set_block(pg_temp.b(), pg_temp.a(), 'block'));
select pg_temp.code('A cannot send to B now',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'email_person', pg_temp.tony(), null), 'cannot_send');
select pg_temp.ok('B unblocks A', public.snr_set_block(pg_temp.b(), pg_temp.a(), null));
select pg_temp.ok('B turns receiving off', public.snr_set_prefs(pg_temp.b(), false, false, false));
select pg_temp.code('A cannot send to B now (same answer)',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'email_person', pg_temp.tony(), null), 'cannot_send');
select pg_temp.ok('B turns receiving on, push for transfers too', public.snr_set_prefs(pg_temp.b(), true, true, false));
select pg_temp.expect('Push only when B opted in',
  (select pg_temp.ok('A sends Tony again', public.snr_send(pg_temp.a(), pg_temp.b(), 'email_person', pg_temp.tony(), null)) ->> 'push'),
  'true');
insert into t_ids select 'tr_late', id from public.snr_transfers
  where sender_id = pg_temp.a() and recipient_id = pg_temp.b() and kind = 'email_person' and status = 'pending';
select pg_temp.ok('B has seen the answers to their proposals', public.snr_mark_seen(pg_temp.b()));
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('Badge counts the new transfer', public.snr_badge()::text, '1');
select pg_temp.as_admin();
select pg_temp.ok('B mutes A', public.snr_set_block(pg_temp.b(), pg_temp.a(), 'mute'));
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('Muted: in the inbox, not in the badge',
  (select count(*) from jsonb_array_elements(public.snr_overview() -> 'received') x where (x ->> 'muted')::boolean)::text
  || '/' || public.snr_badge()::text, '1/0');
select pg_temp.as_admin();
update public.profiles set disabled = true where user_id = pg_temp.a();
select pg_temp.code('A disabled sender''s transfer is paused: it cannot be accepted',
  public.snr_answer_transfer(pg_temp.b(), (select id from t_ids where name = 'tr_late'), true, null, false), 'unavailable');
select pg_temp.as_user(pg_temp.b());
select pg_temp.expect('and is hidden from the inbox', jsonb_array_length(public.snr_overview() -> 'received')::text, '0');
select pg_temp.as_admin();
select pg_temp.code('A disabled user cannot send',
  public.snr_send(pg_temp.a(), pg_temp.b(), 'hot_location', 'e2000000-0000-4000-8000-000000000002', null), 'forbidden');
update public.profiles set disabled = false where user_id = pg_temp.a();

-- ---------- 18. "Open as user" sees nothing of this ----------
insert into public.act_as_sessions (actor_id, target_id, expires_at) values (pg_temp.s(), pg_temp.b(), now() + interval '1 hour');
select pg_temp.as_user(pg_temp.s());
select set_config('request.headers', json_build_object('x-act-as', pg_temp.b())::text, true);
select pg_temp.expect('Acting as B: the inbox is closed', coalesce(public.snr_overview()::text, 'null'), 'null');
select pg_temp.expect('Acting as B: no badge, no links',
  public.snr_badge()::text || '/' || jsonb_array_length(public.snr_my_links(null))::text, '0/0');
select pg_temp.as_admin();

do $$ begin raise notice 'ALL SEND AND REVIEW CHECKS PASSED'; end $$;
rollback;
