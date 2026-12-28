-- =====================================================================
-- RLS checks for groups and sharing.
-- Run in the Supabase SQL editor AFTER the migrations (including 20261231090000_sharing_member_access.sql). Everything happens
-- inside one transaction that is rolled back at the end: it creates four
-- throwaway accounts (@example.invalid), checks what each can see and do,
-- and leaves nothing behind. Every check prints "ok ..."; the first failure
-- stops the script with "FAIL ...".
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

-- rows touched by a statement
create function pg_temp.affected(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

-- the statement must fail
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

-- ---------- four accounts: A owner, B recipient, C stranger, D group member ----------
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'sharing-test-a@example.invalid'),
  ('b0000000-0000-4000-8000-000000000002', 'sharing-test-b@example.invalid'),
  ('c0000000-0000-4000-8000-000000000003', 'sharing-test-c@example.invalid'),
  ('d0000000-0000-4000-8000-000000000004', 'sharing-test-d@example.invalid');
update public.profiles set display_name = 'Test ' || upper(substr(email, 14, 1))
where user_id in ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002',
                  'c0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004');

-- A's data
insert into public.folders (id, user_id, name) values
  ('f1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A shared folder'),
  ('f2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'A private folder');
insert into public.places (id, user_id, folder_id, name, district) values
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'P1', 'Zgharta'),
  ('92000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'P2', 'Koura'),
  ('93000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002', 'P3', 'Zgharta'),
  ('94000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', null, 'Single', 'Batroun');
insert into public.books (id, user_id, title) values
  ('b1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A shared book'),
  ('b2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'A private book');
insert into public.pages (id, user_id, book_id, title) values
  ('e1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Page 1'),
  ('e2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000002', 'Private page');
insert into public.bubbles (id, user_id, page_id, type, content) values
  ('cb100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'task', 'Buy'),
  ('cb200000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'text', 'Secret');
insert into public.task_details (bubble_id, user_id) values ('cb100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
insert into public.reminder_details (bubble_id, user_id, remind_at) values ('cb100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '1 day');
insert into public.saved_maps (id, user_id, name, stops) values ('5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A map', '[]');
insert into public.hot_locations (user_id, name) values ('a0000000-0000-4000-8000-000000000001', 'A hot');
insert into public.contacts (id, user_id, name) values ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A contact');
insert into public.contact_phones (user_id, contact_id, number_e164) values ('a0000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', '+9613000000');
insert into public.email_people (id, user_id, name) values ('ee000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'A person');
insert into public.email_addresses (user_id, person_id, email) values ('a0000000-0000-4000-8000-000000000001', 'ee000000-0000-4000-8000-000000000001', 'x@example.invalid');
insert into public.push_subscriptions (user_id, endpoint) values ('a0000000-0000-4000-8000-000000000001', 'https://push.example.invalid/a');
-- D's data
insert into public.hot_locations (user_id, name) values ('d0000000-0000-4000-8000-000000000004', 'D hot');

-- ---------- 1. Nothing is shared by default ----------
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B sees none of A''s folders', (select count(*) from public.folders), 0);
select pg_temp.expect('B sees none of A''s places', (select count(*) from public.places), 0);
select pg_temp.expect('B sees none of A''s books', (select count(*) from public.books), 0);
select pg_temp.expect('B sees none of A''s pages', (select count(*) from public.pages), 0);
select pg_temp.expect('B sees none of A''s bubbles', (select count(*) from public.bubbles), 0);
select pg_temp.expect('B sees no tasks', (select count(*) from public.task_details), 0);
select pg_temp.expect('B sees no reminders', (select count(*) from public.reminder_details), 0);
select pg_temp.expect('B sees no saved maps', (select count(*) from public.saved_maps), 0);
select pg_temp.expect('B sees no hot locations', (select count(*) from public.hot_locations), 0);
select pg_temp.expect('B sees no contacts', (select count(*) from public.contacts), 0);
select pg_temp.expect('B sees no phones', (select count(*) from public.contact_phones), 0);
select pg_temp.expect('B sees no email people', (select count(*) from public.email_people), 0);
select pg_temp.expect('B sees no email addresses', (select count(*) from public.email_addresses), 0);
select pg_temp.expect('B sees no push subscriptions', (select count(*) from public.push_subscriptions), 0);
select pg_temp.expect('B sees no profiles but their own', (select count(*) from public.profiles), 1);
select pg_temp.fails('B cannot read share_grants', 'select * from public.share_grants');
select pg_temp.fails('B cannot read invitations', 'select * from public.invitations');
select pg_temp.fails('B cannot read groups', 'select * from public.groups');
select pg_temp.fails('B cannot write share_grants',
  $q$insert into public.share_grants (owner_id, kind, ref_id, grantee_user_id)
     values ('a0000000-0000-4000-8000-000000000001', 'folder', 'f1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002')$q$);
select pg_temp.fails('B cannot call the server-only functions',
  $q$select public.sharing_create_grant('b0000000-0000-4000-8000-000000000002', 'folder', 'f1000000-0000-4000-8000-000000000001', null,
     'c0000000-0000-4000-8000-000000000003', null, 'view', false, null)$q$);
select pg_temp.fails('B cannot add a place to A''s folder',
  $q$insert into public.places (folder_id, name) values ('f1000000-0000-4000-8000-000000000001', 'sneaky')$q$);
select pg_temp.fails('B cannot attach a task to A''s bubble',
  $q$insert into public.link_details (bubble_id, url) values ('cb100000-0000-4000-8000-000000000001', 'https://example.invalid')$q$);

-- ---------- 2. A direct invitation locked to B's email: folder F1 view, book B1 edit ----------
select pg_temp.as_admin();
select pg_temp.ok('A creates a locked direct invitation', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('1', 64), 'direct', null, 'sharing-test-b@example.invalid', 1,
  now() + interval '7 days',
  '[{"kind":"folder","ref_id":"f1000000-0000-4000-8000-000000000001","permission":"view"},
    {"kind":"book","ref_id":"b1000000-0000-4000-8000-000000000001","permission":"edit","allow_copy":true}]'::jsonb));
select pg_temp.code('B cannot invite with A''s folder', public.sharing_create_invitation(
  'b0000000-0000-4000-8000-000000000002', repeat('9', 64), 'direct', null, null, 1, now() + interval '1 day',
  '[{"kind":"folder","ref_id":"f1000000-0000-4000-8000-000000000001"}]'::jsonb), 'not_owner');
select pg_temp.code('C cannot use a link locked to B', public.sharing_preview('c0000000-0000-4000-8000-000000000003', repeat('1', 64), null), 'invalid');
select pg_temp.code('A cannot accept their own invitation', public.sharing_respond('a0000000-0000-4000-8000-000000000001', repeat('1', 64), null, true), 'invalid');
select pg_temp.code('A wrong token is refused', public.sharing_preview('b0000000-0000-4000-8000-000000000002', repeat('2', 64), null), 'invalid');
select pg_temp.ok('B previews the invitation', public.sharing_preview('b0000000-0000-4000-8000-000000000002', repeat('1', 64), null));

-- opening the link grants nothing by itself
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Preview alone shares nothing', (select count(*) from public.places), 0);
select pg_temp.expect('B has one invitation waiting', public.pending_invitation_count(), 1);

select pg_temp.as_admin();
select pg_temp.ok('B accepts', public.sharing_respond('b0000000-0000-4000-8000-000000000002', repeat('1', 64), null, true));
select pg_temp.code('The link cannot be used again', public.sharing_respond('b0000000-0000-4000-8000-000000000002', repeat('1', 64), null, true), 'invalid');
select pg_temp.code('Nobody else can use it after', public.sharing_preview('d0000000-0000-4000-8000-000000000004', repeat('1', 64), null), 'invalid');

-- ---------- 3. What B can see and do now ----------
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B sees the shared folder only', (select count(*) from public.folders), 1);
select pg_temp.expect('B sees its two places only', (select count(*) from public.places), 2);
select pg_temp.expect('B does not see the private folder''s place',
  (select count(*) from public.places where id = '93000000-0000-4000-8000-000000000003'), 0);
select pg_temp.expect('B does not see single locations', (select count(*) from public.places where folder_id is null), 0);
select pg_temp.expect('B cannot change a view-only place',
  pg_temp.affected($q$update public.places set name = 'changed' where id = '91000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('B cannot delete a view-only place',
  pg_temp.affected($q$delete from public.places where id = '91000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.fails('B cannot add to a view-only folder',
  $q$insert into public.places (folder_id, name) values ('f1000000-0000-4000-8000-000000000001', 'x')$q$);
select pg_temp.expect('B cannot rename the shared folder',
  pg_temp.affected($q$update public.folders set name = 'mine' where id = 'f1000000-0000-4000-8000-000000000001'$q$), 0);

select pg_temp.expect('B sees the shared book only', (select count(*) from public.books), 1);
select pg_temp.expect('B sees its page only', (select count(*) from public.pages), 1);
select pg_temp.expect('B sees its bubble only', (select count(*) from public.bubbles), 1);
select pg_temp.expect('B sees its task', (select count(*) from public.task_details), 1);
select pg_temp.expect('B sees its reminder (read only)', (select count(*) from public.reminder_details), 1);
select pg_temp.expect('B can tick the task (edit)',
  pg_temp.affected($q$update public.task_details set is_done = true where bubble_id = 'cb100000-0000-4000-8000-000000000001'$q$), 1);
select pg_temp.expect('B cannot change the reminder',
  pg_temp.affected($q$update public.reminder_details set is_sent = true where bubble_id = 'cb100000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.expect('B can add a page to the edit-shared book',
  pg_temp.affected($q$insert into public.pages (id, book_id, title) values ('e3000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', 'By B')$q$), 1);
select pg_temp.expect('B can add a bubble there',
  pg_temp.affected($q$insert into public.bubbles (id, page_id, type, content) values ('cb300000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000003', 'text', 'hi')$q$), 1);
select pg_temp.fails('B cannot add a reminder to A''s book',
  $q$insert into public.reminder_details (bubble_id, remind_at) values ('cb300000-0000-4000-8000-000000000003', now())$q$);
select pg_temp.expect('B cannot rename the shared book',
  pg_temp.affected($q$update public.books set title = 'mine' where id = 'b1000000-0000-4000-8000-000000000001'$q$), 0);
select pg_temp.fails('B cannot add a page to A''s private book',
  $q$insert into public.pages (book_id, title) values ('b2000000-0000-4000-8000-000000000002', 'x')$q$);
-- B moves the shared page into a book of B's own: refused
insert into public.books (id, title) values ('b3000000-0000-4000-8000-000000000003', 'B own book');
select pg_temp.fails('B cannot move A''s page into B''s book',
  $q$update public.pages set book_id = 'b3000000-0000-4000-8000-000000000003' where id = 'e1000000-0000-4000-8000-000000000001'$q$);
select pg_temp.expect('Re-sharing: B has no grant of their own to give', (select count(*) from public.my_shares()), 0);

select pg_temp.as_admin();
select pg_temp.expect('The page B wrote belongs to A',
  (select count(*) from public.pages where id = 'e3000000-0000-4000-8000-000000000003' and user_id = 'a0000000-0000-4000-8000-000000000001'), 1);
select pg_temp.expect('The bubble B wrote belongs to A and records B as editor',
  (select count(*) from public.bubbles where id = 'cb300000-0000-4000-8000-000000000003'
     and user_id = 'a0000000-0000-4000-8000-000000000001' and updated_by = 'b0000000-0000-4000-8000-000000000002'), 1);
select pg_temp.code('B cannot re-share A''s folder', public.sharing_create_grant(
  'b0000000-0000-4000-8000-000000000002', 'folder', 'f1000000-0000-4000-8000-000000000001', null,
  'a0000000-0000-4000-8000-000000000001', null, 'view', false, null), 'not_owner');
select pg_temp.code('A cannot share with a stranger (not connected)', public.sharing_create_grant(
  'a0000000-0000-4000-8000-000000000001', 'folder', 'f2000000-0000-4000-8000-000000000002', null,
  'c0000000-0000-4000-8000-000000000003', null, 'view', false, null), 'not_connected');
select pg_temp.code('Edit is refused on a saved map', public.sharing_create_grant(
  'a0000000-0000-4000-8000-000000000001', 'saved_map', '5a000000-0000-4000-8000-000000000001', null,
  'b0000000-0000-4000-8000-000000000002', null, 'edit', false, null), 'bad_permission');

-- the owner's own editing is unchanged
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A adds a place to their own folder',
  pg_temp.affected($q$insert into public.places (folder_id, name) values ('f2000000-0000-4000-8000-000000000002', 'New')$q$), 1);
select pg_temp.expect('A moves a place between their folders',
  pg_temp.affected($q$update public.places set folder_id = 'f1000000-0000-4000-8000-000000000001' where id = '93000000-0000-4000-8000-000000000003'$q$), 1);
select pg_temp.expect('A makes it a single location',
  pg_temp.affected($q$update public.places set folder_id = null where id = '93000000-0000-4000-8000-000000000003'$q$), 1);
select pg_temp.expect('A puts it back',
  pg_temp.affected($q$update public.places set folder_id = 'f2000000-0000-4000-8000-000000000002' where id = '93000000-0000-4000-8000-000000000003'$q$), 1);
select pg_temp.expect('A adds a reminder to their own note',
  pg_temp.affected($q$insert into public.reminder_details (bubble_id, remind_at) values ('cb200000-0000-4000-8000-000000000002', now())$q$), 1);
select pg_temp.fails('A cannot add a place to a folder that does not exist',
  $q$insert into public.places (folder_id, name) values ((select gen_random_uuid()), 'orphan')$q$);

-- C still sees nothing
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('C sees no places', (select count(*) from public.places), 0);
select pg_temp.expect('C sees no pages', (select count(*) from public.pages), 0);
select pg_temp.expect('C sees nothing shared', (select count(*) from public.shared_with_me()), 0);

-- ---------- 4. Revoke and expiry end access at once ----------
select pg_temp.as_admin();
select pg_temp.ok('A revokes the folder share', public.sharing_revoke_grant('a0000000-0000-4000-8000-000000000001',
  (select id from public.share_grants where kind = 'folder' and grantee_user_id = 'b0000000-0000-4000-8000-000000000002' and revoked_at is null)));
update public.share_grants set expires_at = now() - interval '1 second'
where kind = 'book' and grantee_user_id = 'b0000000-0000-4000-8000-000000000002';
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('After revoke B sees no places', (select count(*) from public.places), 0);
select pg_temp.expect('After expiry B sees no pages', (select count(*) from public.pages), 0);
select pg_temp.expect('After expiry B cannot edit', pg_temp.affected($q$update public.bubbles set content = 'x' where id = 'cb100000-0000-4000-8000-000000000001'$q$), 0);

-- ---------- 5. A group with three members ----------
select pg_temp.as_admin();
select set_config('test.team', (pg_temp.ok('A creates a group', public.sharing_create_group('a0000000-0000-4000-8000-000000000001', 'Team')))::text, true);
select pg_temp.ok('A creates a 2-use group link', public.sharing_create_invitation(
  'a0000000-0000-4000-8000-000000000001', repeat('3', 64), 'group', current_setting('test.team')::uuid,
  null, 2, now() + interval '7 days', null));
select pg_temp.ok('B joins', public.sharing_respond('b0000000-0000-4000-8000-000000000002', repeat('3', 64), null, true));
select pg_temp.code('B cannot join twice', public.sharing_preview('b0000000-0000-4000-8000-000000000002', repeat('3', 64), null), 'invalid');
select pg_temp.ok('D joins', public.sharing_respond('d0000000-0000-4000-8000-000000000004', repeat('3', 64), null, true));
select pg_temp.code('The used-up link is refused', public.sharing_preview('c0000000-0000-4000-8000-000000000003', repeat('3', 64), null), 'invalid');
select pg_temp.code('A plain member cannot invite', public.sharing_create_invitation(
  'd0000000-0000-4000-8000-000000000004', repeat('4', 64), 'group', current_setting('test.team')::uuid,
  null, null, now() + interval '7 days', null), 'forbidden');
select pg_temp.ok('D shares their hot locations with the group', public.sharing_create_grant(
  'd0000000-0000-4000-8000-000000000004', 'hot_locations', null, null, null, current_setting('test.team')::uuid,
  'view', false, null));
select pg_temp.ok('A shares contacts with the group', public.sharing_create_grant(
  'a0000000-0000-4000-8000-000000000001', 'contacts', null, null, null, current_setting('test.team')::uuid,
  'view', false, null));
select pg_temp.code('Contacts can never be offered for copying', public.sharing_create_grant(
  'a0000000-0000-4000-8000-000000000001', 'contacts', null, null, null, current_setting('test.team')::uuid,
  'view', true, null), 'no_copy');

select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B sees D''s hot location through the group', (select count(*) from public.hot_locations), 1);
select pg_temp.expect('B sees A''s contact through the group', (select count(*) from public.contacts), 1);
select pg_temp.expect('B sees its phone', (select count(*) from public.contact_phones), 1);
select pg_temp.expect('B cannot change A''s contact', pg_temp.affected($q$update public.contacts set name = 'x'$q$), 0);
select pg_temp.expect('B sees the 3 members', (select count(*) from public.group_roster((select group_id from public.my_groups() limit 1))), 3);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A sees own + D''s hot location', (select count(*) from public.hot_locations), 2);
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('C (not a member) sees no hot locations', (select count(*) from public.hot_locations), 0);
select pg_temp.expect('C cannot list the group''s members',
  (select count(*) from public.group_roster(current_setting('test.team')::uuid)), 0);

-- ---------- 5b. The group owner hides one share from one member ----------
select pg_temp.as_admin();
select set_config('test.dhot', (select id::text from public.share_grants
  where owner_id = 'd0000000-0000-4000-8000-000000000004' and kind = 'hot_locations' and revoked_at is null), true);
select pg_temp.code('A plain member cannot hide someone else''s share', public.sharing_set_member_access(
  'b0000000-0000-4000-8000-000000000002', current_setting('test.dhot')::uuid, 'a0000000-0000-4000-8000-000000000001', true), 'forbidden');
select pg_temp.ok('The group owner hides D''s hot locations from B', public.sharing_set_member_access(
  'a0000000-0000-4000-8000-000000000001', current_setting('test.dhot')::uuid, 'b0000000-0000-4000-8000-000000000002', true));
select pg_temp.code('The sharer cannot be hidden from their own share', public.sharing_set_member_access(
  'a0000000-0000-4000-8000-000000000001', current_setting('test.dhot')::uuid, 'd0000000-0000-4000-8000-000000000004', true), 'same_user');
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Hidden: B no longer sees D''s hot location', (select count(*) from public.hot_locations), 0);
select pg_temp.expect('B still sees A''s contacts through the group', (select count(*) from public.contacts), 1);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A (not hidden) still sees D''s hot location', (select count(*) from public.hot_locations), 2);
select pg_temp.expect('A sees the group''s 2 shares and who they are hidden from',
  (select count(*) from public.group_shares(current_setting('test.team')::uuid)), 2);
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select pg_temp.expect('C (not a member) sees none of the group''s shares',
  (select count(*) from public.group_shares(current_setting('test.team')::uuid)), 0);
select pg_temp.as_admin();
select pg_temp.ok('The owner shows it to B again', public.sharing_set_member_access(
  'a0000000-0000-4000-8000-000000000001', current_setting('test.dhot')::uuid, 'b0000000-0000-4000-8000-000000000002', false));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('Shown again: B sees D''s hot location', (select count(*) from public.hot_locations), 1);

-- ---------- 6. Leaving and removal ----------
select pg_temp.as_admin();
select pg_temp.ok('D leaves', public.sharing_remove_member('d0000000-0000-4000-8000-000000000004',
  current_setting('test.team')::uuid, 'd0000000-0000-4000-8000-000000000004'));
select pg_temp.expect('D''s grant to the group was revoked',
  (select count(*) from public.share_grants where owner_id = 'd0000000-0000-4000-8000-000000000004' and revoked_at is null), 0);
select pg_temp.as_user('d0000000-0000-4000-8000-000000000004');
select pg_temp.expect('D no longer sees A''s contacts', (select count(*) from public.contacts), 0);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect('A no longer sees D''s hot location', (select count(*) from public.hot_locations), 1);

select pg_temp.as_admin();
select pg_temp.code('The owner cannot leave', public.sharing_remove_member('a0000000-0000-4000-8000-000000000001',
  current_setting('test.team')::uuid, 'a0000000-0000-4000-8000-000000000001'), 'owner_cannot_leave');
select pg_temp.ok('A promotes B to group admin', public.sharing_set_member_role('a0000000-0000-4000-8000-000000000001',
  current_setting('test.team')::uuid, 'b0000000-0000-4000-8000-000000000002', 'admin'));
select pg_temp.code('A group admin cannot remove the owner', public.sharing_remove_member('b0000000-0000-4000-8000-000000000002',
  current_setting('test.team')::uuid, 'a0000000-0000-4000-8000-000000000001'), 'forbidden');
select pg_temp.ok('A transfers ownership to B', public.sharing_transfer_group('a0000000-0000-4000-8000-000000000001',
  current_setting('test.team')::uuid, 'b0000000-0000-4000-8000-000000000002'));
select pg_temp.expect('The group has exactly one owner',
  (select count(*) from public.group_members where group_id = current_setting('test.team')::uuid and role = 'owner'), 1);
select pg_temp.ok('B (new owner) removes A', public.sharing_remove_member('b0000000-0000-4000-8000-000000000002',
  current_setting('test.team')::uuid, 'a0000000-0000-4000-8000-000000000001'));
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('After A is removed, A''s contacts are gone for B', (select count(*) from public.contacts), 0);

-- ---------- 7. Disabled owner, act-as, and push subscriptions ----------
select pg_temp.as_admin();
select public.sharing_create_grant('a0000000-0000-4000-8000-000000000001', 'single_locations', null, null,
  'b0000000-0000-4000-8000-000000000002', null, 'view', false, null);
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B sees A''s single location', (select count(*) from public.places), 1);
select pg_temp.as_admin();
update public.profiles set disabled = true where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('A disabled: B sees nothing of A', (select count(*) from public.places), 0);
select pg_temp.as_admin();
update public.profiles set disabled = false where user_id = 'a0000000-0000-4000-8000-000000000001';
update public.profiles set disabled = true where user_id = 'b0000000-0000-4000-8000-000000000002';
select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B disabled: B sees nothing', (select count(*) from public.places), 0);
select pg_temp.as_admin();
update public.profiles set disabled = false where user_id = 'b0000000-0000-4000-8000-000000000002';

-- C becomes a (test) super admin and opens B's account: only B's own rows, never what is shared with B
update public.profiles set role = 'super_admin' where user_id = 'c0000000-0000-4000-8000-000000000003';
insert into public.act_as_sessions (actor_id, target_id, expires_at)
values ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002', now() + interval '1 hour');
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select set_config('request.headers', '{"x-act-as":"b0000000-0000-4000-8000-000000000002"}', true);
select pg_temp.expect('Acting as B: B''s own book is visible', (select count(*) from public.books), 1);
select pg_temp.expect('Acting as B: nothing shared with B is visible', (select count(*) from public.places), 0);
select pg_temp.expect('Acting as B: no shares listed', (select count(*) from public.shared_with_me()), 0);

select pg_temp.as_user('b0000000-0000-4000-8000-000000000002');
select pg_temp.expect('B still cannot see A''s push subscription', (select count(*) from public.push_subscriptions), 0);

select pg_temp.as_admin();
do $$ begin raise notice 'ALL SHARING CHECKS PASSED'; end $$;
rollback;
