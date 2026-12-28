-- =====================================================================
-- RLS checks for live screen access (per-section toggles).
-- Run in the Supabase SQL editor AFTER 20270101090000_live_screen_access.sql.
-- Everything happens inside one transaction that is rolled back at the end:
-- it creates five throwaway accounts (@example.invalid), checks what each can
-- see and do, and leaves nothing behind. Every check prints "ok ...";
-- the first failure stops the script with "FAIL ...".
-- =====================================================================
begin;

-- ---------- helpers (temporary, gone after the transaction) ----------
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

create function pg_temp.expect(label text, got bigint, want bigint) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: got %, want %', label, got, want;
  end if;
  raise notice 'ok  %', label;
end $$;

create function pg_temp.affected(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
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

create function pg_temp.ok(label text, r jsonb) returns uuid language plpgsql as $$
begin
  if not coalesce((r ->> 'ok')::boolean, false) then
    raise exception 'FAIL %: %', label, r;
  end if;
  raise notice 'ok  %', label;
  return nullif(r ->> 'id', '')::uuid;
end $$;

create function pg_temp.code(label text, r jsonb, want text) returns void language plpgsql as $$
begin
  if coalesce(r ->> 'code', 'ok') <> want then
    raise exception 'FAIL %: got %, want code %', label, r, want;
  end if;
  raise notice 'ok  % (%)', label, want;
end $$;

-- how many of A's rows the current user sees in each table
create function pg_temp.seen(t text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from public.%I where user_id = %L', t, 'a0000000-0000-4000-8000-000000000001') into n;
  return n;
end $$;

create function pg_temp.g() returns uuid language sql as $$ select current_setting('test.team')::uuid $$;

-- ---------- accounts: A owner, B and C group members, D and E join later ----------
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'live-test-a@example.invalid'),
  ('b0000000-0000-4000-8000-000000000002', 'live-test-b@example.invalid'),
  ('c0000000-0000-4000-8000-000000000003', 'live-test-c@example.invalid'),
  ('d0000000-0000-4000-8000-000000000004', 'live-test-d@example.invalid'),
  ('e0000000-0000-4000-8000-000000000005', 'live-test-e@example.invalid');
update public.profiles set display_name = 'Test ' || upper(substr(email, 11, 1))
where email like 'live-test-%@example.invalid';

-- A's data: one row in every section
insert into public.folders (id, user_id, name) values
  ('f1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A folder');
insert into public.places (id, user_id, folder_id, name, district) values
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'P1', 'Zgharta'),
  ('94000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', null, 'Single', 'Batroun');
insert into public.custom_cadasters (user_id, district, name) values
  ('a0000000-0000-4000-8000-000000000001', 'Zgharta', 'My cadaster');
insert into public.books (id, user_id, title) values
  ('b1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A book');
insert into public.pages (id, user_id, book_id, title) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Page');
insert into public.bubbles (id, user_id, page_id, type, content) values
  ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'task', 'Do it'),
  ('c2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'reminder', 'Call');
insert into public.task_details (bubble_id, user_id) values ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
insert into public.link_details (bubble_id, user_id, url) values ('c2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'https://example.invalid');
insert into public.reminder_details (bubble_id, user_id, remind_at) values ('c2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', now() + interval '1 day');
insert into public.saved_maps (user_id, name) values ('a0000000-0000-4000-8000-000000000001', 'A map');
insert into public.hot_locations (user_id, name) values ('a0000000-0000-4000-8000-000000000001', 'Hot');
insert into public.contacts (id, user_id, name) values ('cc000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Third party');
insert into public.contact_phones (user_id, contact_id, number_e164) values ('a0000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001', '+9613000000');
insert into public.contact_emails (user_id, contact_id, email) values ('a0000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001', 'x@example.invalid');
insert into public.email_people (id, user_id, name) values ('ee000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Person');
insert into public.email_addresses (user_id, person_id, email) values ('a0000000-0000-4000-8000-000000000001', 'ee000000-0000-4000-8000-000000000001', 'p@example.invalid');
insert into public.push_subscriptions (user_id, endpoint) values ('a0000000-0000-4000-8000-000000000001', 'https://push.example.invalid/a');
-- B's own data (for the "directional" checks)
insert into public.folders (id, user_id, name) values
  ('f9000000-0000-4000-8000-000000000009', 'b0000000-0000-4000-8000-000000000002', 'B folder');
insert into public.books (user_id, title) values ('b0000000-0000-4000-8000-000000000002', 'B book');

-- ---------- 1. Nothing by default ----------
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Default: B sees no folders of A', pg_temp.seen('folders'), 0);
select pg_temp.expect('Default: B sees no places of A', pg_temp.seen('places'), 0);
select pg_temp.expect('Default: B sees no notes of A', pg_temp.seen('books'), 0);
select pg_temp.expect('Default: view_access is empty', jsonb_array_length(public.view_access('a0000000-0000-4000-8000-000000000001') -> 'sections'), 0);
select pg_temp.fails('Browser cannot read section_grants', 'select count(*) from public.section_grants');
select pg_temp.fails('Browser cannot read access_settings', 'select count(*) from public.access_settings');
select pg_temp.fails('Browser cannot read access_requests', 'select count(*) from public.access_requests');
select pg_temp.fails('Browser cannot call sharing_group_access',
  $q$select public.sharing_group_access('b0000000-0000-4000-8000-000000000002', null, 'off', '{}')$q$);
select pg_temp.fails('Browser cannot call sharing_direct_access',
  $q$select public.sharing_direct_access('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'set', '{"section":"notes","on":true}')$q$);
select pg_temp.fails('Browser cannot call valid_grants_to_me', 'select count(*) from public.valid_grants_to_me()');
select pg_temp.fails('Browser cannot create invitations',
  $q$select public.sharing_create_invitation('b0000000-0000-4000-8000-000000000002', repeat('9', 64), 'direct', null, null, 1, now() + interval '1 day', '{folders}', false)$q$);
select pg_temp.as_admin();

-- ---------- 2. Direct connection: A invites B with Folders on ----------
select pg_temp.ok('A creates a direct invitation (folders)', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('1', 64), 'direct', null, null, 1, now() + interval '1 day',
  '{folders}', false));
select pg_temp.code('Unknown section refused', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('8', 64), 'direct', null, null, 1, now() + interval '1 day',
  '{passwords}', false), 'bad_section');
select pg_temp.expect('Preview lists the sections',
  jsonb_array_length(public.sharing_preview('b0000000-0000-4000-8000-000000000002', repeat('1', 64), null) -> 'sections'), 1);
select pg_temp.ok('B accepts', public.sharing_respond('b0000000-0000-4000-8000-000000000002', repeat('1', 64), null, true));

select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Folders on: B sees A''s folder', pg_temp.seen('folders'), 1);
select pg_temp.expect('Folders on: B sees A''s places (incl. single)', pg_temp.seen('places'), 2);
select pg_temp.expect('Folders on: B sees A''s custom cadasters', pg_temp.seen('custom_cadasters'), 1);
select pg_temp.expect('Notes off: books hidden', pg_temp.seen('books'), 0);
select pg_temp.expect('Notes off: pages hidden', pg_temp.seen('pages'), 0);
select pg_temp.expect('Notes off: bubbles hidden', pg_temp.seen('bubbles'), 0);
select pg_temp.expect('Notes off: task details hidden', pg_temp.seen('task_details'), 0);
select pg_temp.expect('Maps off: hidden', pg_temp.seen('saved_maps'), 0);
select pg_temp.expect('Hot locations off: hidden', pg_temp.seen('hot_locations'), 0);
select pg_temp.expect('Contacts off: hidden', pg_temp.seen('contacts'), 0);
select pg_temp.expect('Contacts off: phones hidden', (select count(*) from public.contact_phones), 0);
select pg_temp.expect('Contacts off: contact emails hidden', (select count(*) from public.contact_emails), 0);
select pg_temp.expect('Emails off: hidden', pg_temp.seen('email_people'), 0);
select pg_temp.expect('Emails off: addresses hidden', (select count(*) from public.email_addresses), 0);
select pg_temp.expect('Push subscriptions never visible', (select count(*) from public.push_subscriptions), 0);
select pg_temp.expect('Reminder details never visible', (select count(*) from public.reminder_details), 0);
select pg_temp.expect('Other profiles never visible', (select count(*) from public.profiles), 1);
select pg_temp.expect('view_access lists folders', jsonb_array_length(public.view_access('a0000000-0000-4000-8000-000000000001') -> 'sections'), 1);
select pg_temp.expect('Copy is off', jsonb_array_length(public.view_access('a0000000-0000-4000-8000-000000000001') -> 'copy_sections'), 0);
-- read only, whatever B sends
select pg_temp.fails('Viewer cannot add a place to A''s folder',
  $q$insert into public.places (folder_id, name) values ('f1000000-0000-4000-8000-000000000001', 'Sneaky')$q$);
select pg_temp.fails('Viewer cannot add a place owned by A',
  $q$insert into public.places (user_id, folder_id, name) values ('a0000000-0000-4000-8000-000000000001', null, 'Sneaky')$q$);
select pg_temp.expect('Viewer cannot edit A''s place',
  pg_temp.affected($q$update public.places set name = 'x' where id = '91000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('Viewer cannot delete A''s place',
  pg_temp.affected($q$delete from public.places where id = '91000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('Viewer cannot rename A''s folder',
  pg_temp.affected($q$update public.folders set name = 'x' where id = 'f1000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('Viewer cannot delete A''s folder',
  pg_temp.affected($q$delete from public.folders where id = 'f1000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('Viewer cannot delete A''s cadaster',
  pg_temp.affected($q$delete from public.custom_cadasters where user_id = 'a0000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.fails('Viewer cannot move own place into A''s folder',
  $q$insert into public.places (folder_id, name) values ('f9000000-0000-4000-8000-000000000009', 'Mine');
     update public.places set folder_id = 'f1000000-0000-4000-8000-000000000001' where name = 'Mine'$q$);

-- directional: A sees nothing of B
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('Directional: A sees no folders of B',
  (select count(*) from public.folders where user_id = 'b0000000-0000-4000-8000-000000000002'), 0);
select pg_temp.expect('Overview: one connection', jsonb_array_length(public.sharing_overview() -> 'connections'), 1);
select pg_temp.expect('Overview: A shows B one section',
  jsonb_array_length(public.sharing_overview() -> 'connections' -> 0 -> 'i_show'), 1);
select pg_temp.as_admin();

-- B turns on Notes for A; A then sees B's book, B still only folders of A
select pg_temp.ok('B shows A notes', public.sharing_direct_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', 'set', '{"section":"notes","on":true}'));
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A sees B''s book', (select count(*) from public.books where user_id = 'b0000000-0000-4000-8000-000000000002'), 1);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B still cannot see A''s notes', pg_temp.seen('books'), 0);
select pg_temp.as_admin();

-- copy switch
select pg_temp.ok('A allows copy for B', public.sharing_direct_access('a0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000002', 'options', '{"allow_copy":true}'));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Copy now allowed for folders', jsonb_array_length(public.view_access('a0000000-0000-4000-8000-000000000001') -> 'copy_sections'), 1);
select pg_temp.as_admin();

-- off: immediate
select pg_temp.ok('A turns folders off for B', public.sharing_direct_access('a0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000002', 'set', '{"section":"folders","on":false}'));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Folders off: B sees nothing of A', pg_temp.seen('places'), 0);
select pg_temp.expect('Folders off: view_access empty', jsonb_array_length(public.view_access('a0000000-0000-4000-8000-000000000001') -> 'sections'), 0);
select pg_temp.as_admin();
select pg_temp.code('Strangers cannot get direct access', public.sharing_direct_access('a0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000003', 'set', '{"section":"folders","on":true}'), 'not_connected');

-- ---------- 3. Requests (direct) ----------
select pg_temp.ok('B requests A''s maps', public.sharing_request_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', null, 'maps', 'please'));
select pg_temp.code('Second identical request refused', public.sharing_request_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', null, 'maps', null), 'already_requested');
select pg_temp.code('C (not connected) cannot request', public.sharing_request_access('c0000000-0000-4000-8000-000000000003',
  'a0000000-0000-4000-8000-000000000001', null, 'maps', null), 'not_connected');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A sees one request', jsonb_array_length(public.sharing_overview() -> 'requests_in'), 1);
select pg_temp.expect('Badge counts the request', public.sharing_badge_count(), 1);
select pg_temp.as_admin();
select set_config('test.req', (select id::text from public.access_requests where requester_id = 'b0000000-0000-4000-8000-000000000002' and status = 'pending'), true);
select pg_temp.code('B cannot answer their own request', public.sharing_answer_request('b0000000-0000-4000-8000-000000000002',
  current_setting('test.req')::uuid, true, null), 'not_found');
select pg_temp.ok('A approves', public.sharing_answer_request('a0000000-0000-4000-8000-000000000001',
  current_setting('test.req')::uuid, true, null));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Approved: B sees A''s map', pg_temp.seen('saved_maps'), 1);
select pg_temp.as_admin();
select pg_temp.code('Request for something already visible', public.sharing_request_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', null, 'maps', null), 'already');
select set_config('test.req', (pg_temp.ok('B requests contacts', public.sharing_request_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', null, 'contacts', null)))::text, true);
select pg_temp.ok('A declines', public.sharing_answer_request('a0000000-0000-4000-8000-000000000001',
  current_setting('test.req')::uuid, false, null));
select pg_temp.code('Re-request blocked for a day', public.sharing_request_access('b0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001', null, 'contacts', null), 'too_soon');
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Declined: still no contacts', pg_temp.seen('contacts'), 0);
select pg_temp.as_admin();

-- ---------- 4. Group: A owns, B and C join ----------
select set_config('test.team', (pg_temp.ok('A creates a group', public.sharing_create_group('a0000000-0000-4000-8000-000000000001', 'Team')))::text, true);
select pg_temp.ok('A creates a group link', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('2', 64), 'group', pg_temp.g(), null, null, now() + interval '1 day', '{}', false));
select pg_temp.ok('B joins', public.sharing_respond('b0000000-0000-4000-8000-000000000002', repeat('2', 64), null, true));
select pg_temp.ok('C joins', public.sharing_respond('c0000000-0000-4000-8000-000000000003', repeat('2', 64), null, true));
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Joining shows nothing by default', pg_temp.seen('places') + pg_temp.seen('books'), 0);
select pg_temp.as_admin();

-- same for everyone: notes
select pg_temp.ok('A: notes for everyone', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'sections', '{"sections":["notes"]}'));
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Same mode: C sees A''s book', pg_temp.seen('books'), 1);
select pg_temp.expect('Same mode: C sees pages', pg_temp.seen('pages'), 1);
select pg_temp.expect('Same mode: C sees bubbles', pg_temp.seen('bubbles'), 2);
select pg_temp.expect('Same mode: C sees task details', pg_temp.seen('task_details'), 1);
select pg_temp.expect('Same mode: C sees link details', pg_temp.seen('link_details'), 1);
select pg_temp.expect('Same mode: but never reminder delivery', (select count(*) from public.reminder_details), 0);
select pg_temp.expect('Same mode: C sees no folders', pg_temp.seen('places'), 0);
select pg_temp.fails('Viewer cannot insert into A''s book',
  $q$insert into public.pages (book_id, title) values ('b1000000-0000-4000-8000-000000000001', 'x')$q$);
select pg_temp.fails('Viewer cannot add a reminder to A''s bubble',
  $q$insert into public.reminder_details (bubble_id, remind_at) values ('c1000000-0000-4000-8000-000000000001', now())$q$);
select pg_temp.expect('Viewer cannot tick A''s task',
  pg_temp.affected($q$update public.task_details set is_done = true where bubble_id = 'c1000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('Viewer cannot edit A''s bubble',
  pg_temp.affected($q$update public.bubbles set content = 'x' where user_id = 'a0000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Same mode: B sees A''s book', pg_temp.seen('books'), 1);
select pg_temp.as_admin();
select pg_temp.code('Cells need per-member mode', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'cell', '{"member":"c0000000-0000-4000-8000-000000000003","section":"notes","on":false}'), 'wrong_mode');
select pg_temp.code('Strangers cannot set group access', public.sharing_group_access('d0000000-0000-4000-8000-000000000004', pg_temp.g(),
  'sections', '{"sections":["notes"]}'), 'not_member');
select pg_temp.code('Bad section refused', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'sections', '{"sections":["profiles"]}'), 'bad_section');

-- per member: C loses notes, B keeps them
select pg_temp.ok('A switches to per member', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'mode', '{"mode":"per_member"}'));
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Per member: C keeps what they had', pg_temp.seen('books'), 1);
select pg_temp.as_admin();
select pg_temp.ok('A: C notes off', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'cell', '{"member":"c0000000-0000-4000-8000-000000000003","section":"notes","on":false}'));
select pg_temp.ok('A: C hot locations on', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'cell', '{"member":"c0000000-0000-4000-8000-000000000003","section":"hot_locations","on":true}'));
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Per member: C no notes', pg_temp.seen('books'), 0);
select pg_temp.expect('Per member: C hot locations', pg_temp.seen('hot_locations'), 1);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Per member: B still notes', pg_temp.seen('books'), 1);
select pg_temp.expect('Per member: B no hot locations', pg_temp.seen('hot_locations'), 0);
select pg_temp.as_admin();

-- a new member in per-member mode starts with nothing, even with apply_to_new
select pg_temp.ok('A: apply to people who join later', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'options', '{"apply_to_new":true}'));
select pg_temp.ok('D joins', public.sharing_respond('d0000000-0000-4000-8000-000000000004', repeat('2', 64), null, true));
select pg_temp.as_user('d0000000-0000-4000-8000-000000000004');
select pg_temp.expect('Per member: new member sees nothing', pg_temp.seen('books') + pg_temp.seen('hot_locations'), 0);
select pg_temp.as_admin();

-- back to same: everyone gets exactly folders
select pg_temp.ok('A switches to same (folders)', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'mode', '{"mode":"same","sections":["folders"]}'));
select pg_temp.as_user('d0000000-0000-4000-8000-000000000004');
select pg_temp.expect('Same again: D sees folders', pg_temp.seen('folders'), 1);
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Same again: C lost hot locations', pg_temp.seen('hot_locations'), 0);
select pg_temp.expect('Same again: C sees folders', pg_temp.seen('places'), 2);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Same again: B lost group notes', pg_temp.seen('books'), 0);
select pg_temp.as_admin();

-- new member with apply_to_new ON gets the group switches
select pg_temp.ok('E joins (apply_to_new on)', public.sharing_respond('e0000000-0000-4000-8000-000000000005', repeat('2', 64), null, true));
select pg_temp.as_user('e0000000-0000-4000-8000-000000000005');
select pg_temp.expect('apply_to_new: E sees folders', pg_temp.seen('folders'), 1);
select pg_temp.as_admin();

-- apply_to_new OFF: the next joiner is "late" and sees nothing until included
select pg_temp.ok('A: apply_to_new off', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'options', '{"apply_to_new":false}'));
select pg_temp.ok('E leaves', public.sharing_remove_member('e0000000-0000-4000-8000-000000000005', pg_temp.g(),
  'e0000000-0000-4000-8000-000000000005'));
select pg_temp.as_user('e0000000-0000-4000-8000-000000000005');
select pg_temp.expect('Left: E sees nothing', pg_temp.seen('folders'), 0);
select pg_temp.as_admin();
select pg_temp.ok('A makes a second link', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('4', 64), 'group', pg_temp.g(), null, null, now() + interval '1 day', '{}', false));
select pg_temp.ok('E joins via the new link', public.sharing_respond('e0000000-0000-4000-8000-000000000005', repeat('4', 64), null, true));
select pg_temp.as_user('e0000000-0000-4000-8000-000000000005');
select pg_temp.expect('Late joiner sees nothing', pg_temp.seen('folders'), 0);
select pg_temp.as_admin();
select pg_temp.ok('A turns maps on for everyone', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'sections', '{"sections":["folders","maps"]}'));
select pg_temp.as_user('e0000000-0000-4000-8000-000000000005');
select pg_temp.expect('Late joiner still excluded from new switches', pg_temp.seen('saved_maps'), 0);
select pg_temp.as_admin();
select pg_temp.ok('A includes E', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'include', '{"member":"e0000000-0000-4000-8000-000000000005"}'));
select pg_temp.as_user('e0000000-0000-4000-8000-000000000005');
select pg_temp.expect('Included: E sees folders and maps', pg_temp.seen('folders') + pg_temp.seen('saved_maps'), 2);
select pg_temp.as_admin();

-- the group owner can't change anyone else's switches
select pg_temp.ok('C shows the group their (empty) notes', public.sharing_group_access('c0000000-0000-4000-8000-000000000003', pg_temp.g(),
  'sections', '{"sections":["notes"]}'));
select pg_temp.expect('Only C''s own settings exist for C',
  (select count(*) from public.access_settings where owner_id = 'c0000000-0000-4000-8000-000000000003'), 1);

-- ---------- 5. Group requests ----------
select set_config('test.req', (pg_temp.ok('C asks A for contacts', public.sharing_request_access('c0000000-0000-4000-8000-000000000003',
  'a0000000-0000-4000-8000-000000000001', pg_temp.g(), 'contacts', null)))::text, true);
select pg_temp.code('Same mode needs a scope', public.sharing_answer_request('a0000000-0000-4000-8000-000000000001',
  current_setting('test.req')::uuid, true, null), 'bad_scope');
select pg_temp.ok('A approves for C only', public.sharing_answer_request('a0000000-0000-4000-8000-000000000001',
  current_setting('test.req')::uuid, true, 'only'));
select pg_temp.expect('"Only this person" switched the group to per member',
  (select count(*) from public.access_settings where owner_id = 'a0000000-0000-4000-8000-000000000001' and group_id = pg_temp.g() and mode = 'per_member'), 1);
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('C sees A''s contacts', pg_temp.seen('contacts'), 1);
select pg_temp.expect('C sees the contact phones', (select count(*) from public.contact_phones), 1);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B does not see A''s contacts', pg_temp.seen('contacts'), 0);
select pg_temp.as_admin();

-- ---------- 6. Removing / leaving ends access both ways ----------
select pg_temp.ok('A: everyone gets folders (same)', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'mode', '{"mode":"same","sections":["folders"]}'));
select pg_temp.ok('B shows the group folders', public.sharing_group_access('b0000000-0000-4000-8000-000000000002', pg_temp.g(),
  'sections', '{"sections":["folders"]}'));
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A sees B''s folder through the group',
  (select count(*) from public.folders where user_id = 'b0000000-0000-4000-8000-000000000002'), 1);
select pg_temp.as_admin();
select pg_temp.ok('Disconnect A and B (direct)', public.sharing_disconnect('a0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000002'));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Disconnected: B lost the direct map', pg_temp.seen('saved_maps'), 0);
select pg_temp.expect('Disconnected: B keeps group folders', pg_temp.seen('folders'), 1);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('Disconnected: A lost B''s direct notes',
  (select count(*) from public.books where user_id = 'b0000000-0000-4000-8000-000000000002'), 0);
select pg_temp.as_admin();
select pg_temp.ok('A removes B from the group', public.sharing_remove_member('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'b0000000-0000-4000-8000-000000000002'));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Removed: B sees nothing of A', pg_temp.seen('folders') + pg_temp.seen('places'), 0);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('Removed: A sees nothing of B',
  (select count(*) from public.folders where user_id = 'b0000000-0000-4000-8000-000000000002'), 0);
select pg_temp.as_admin();
select pg_temp.expect('Removed: no grants left either way for B',
  (select count(*) from public.section_grants where 'b0000000-0000-4000-8000-000000000002' in (owner_id, grantee_id)), 0);

-- ---------- 7. Disabled accounts ----------
update public.profiles set disabled = true where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Owner disabled: C sees nothing of A', pg_temp.seen('folders') + pg_temp.seen('contacts'), 0);
select pg_temp.as_admin();
update public.profiles set disabled = false where user_id = 'a0000000-0000-4000-8000-000000000001';
update public.profiles set disabled = true where user_id = 'c0000000-0000-4000-8000-000000000003';
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Viewer disabled: C sees nothing', pg_temp.seen('folders') + pg_temp.seen('contacts'), 0);
select pg_temp.as_admin();
update public.profiles set disabled = false where user_id = 'c0000000-0000-4000-8000-000000000003';
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Re-enabled: C sees A''s folders again', pg_temp.seen('folders'), 1);
select pg_temp.as_admin();

-- ---------- 8. Super admin acting as C sees only C's own rows ----------
update public.profiles set role = 'super_admin' where user_id = 'd0000000-0000-4000-8000-000000000004';
insert into public.act_as_sessions (actor_id, target_id, expires_at)
values ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003', now() + interval '1 hour');
select pg_temp.as_user('d0000000-0000-4000-8000-000000000004');
select set_config('request.headers', '{"x-act-as":"c0000000-0000-4000-8000-000000000003"}', true);
select pg_temp.expect('Acting as C: nothing shared with C is visible', pg_temp.seen('folders') + pg_temp.seen('contacts'), 0);
select pg_temp.expect('Acting as C: overview is empty', (select count(*) from (select public.sharing_overview() o) x where o is not null), 0);
select pg_temp.as_admin();

-- ---------- 9. Turn everything off ----------
select pg_temp.ok('A turns group access off', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'off', '{}'));
select pg_temp.as_user('d0000000-0000-4000-8000-000000000004');
select pg_temp.expect('Group off: D sees nothing of A', pg_temp.seen('folders'), 0);
select pg_temp.as_admin();
select pg_temp.ok('A: on again', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'sections', '{"sections":["folders"]}'));
select pg_temp.ok('A: turn everything off', public.sharing_access_off_all('a0000000-0000-4000-8000-000000000001'));
select pg_temp.expect('Everything off: no grants of A left',
  (select count(*) from public.section_grants where owner_id = 'a0000000-0000-4000-8000-000000000001'), 0);
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('Everything off: C sees nothing of A', pg_temp.seen('folders') + pg_temp.seen('contacts'), 0);
select pg_temp.as_admin();

-- ---------- 10. Deleting the group ends its access ----------
select pg_temp.ok('A: folders again', public.sharing_group_access('a0000000-0000-4000-8000-000000000001', pg_temp.g(),
  'sections', '{"sections":["folders"]}'));
select pg_temp.ok('A deletes the group', public.sharing_delete_group('a0000000-0000-4000-8000-000000000001', pg_temp.g()));
select pg_temp.expect('Group deleted: no grants or settings left',
  (select count(*) from public.section_grants where group_id = pg_temp.g())
  + (select count(*) from public.access_settings where group_id = pg_temp.g()), 0);

do $$ begin raise notice 'ALL LIVE ACCESS CHECKS PASSED'; end $$;
rollback;
