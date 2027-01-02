# Convi

Personal mobile-first app (Next.js 16 + Supabase) for places, folders, maps, notes, contacts and reminders.

## Run locally

```bash
npm install
npm run dev
```

Environment variables (in `.env.local`, never committed):

| Name | Where it is used |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser and server |
| `SUPABASE_SECRET_KEY` | **server only**: admin API, export/import, reminders |
| `ACCESS_COOKIE_SECRET` | optional, server only. Signs the 60-second account-status cookie. Falls back to `SUPABASE_SECRET_KEY` |
| `NEXT_PUBLIC_APP_URL` | optional, e.g. `https://convi.example.com`. The address invitation links use. If it isn't set, the links use Vercel's production domain |
| VAPID / reminder variables | unchanged |

## Supabase setup (manual, one time)

1. **Run the migrations** in the SQL editor, in this order (each one can be run again safely):
   1. `supabase/migrations/20261228120000_single_locations_custom_cadasters.sql`
   2. `supabase/migrations/20261229090000_roles_and_accounts.sql`
   3. Optional, for speed: `supabase/migrations/20261229090100_optional_indexes.sql` (adds indexes only and skips missing tables)
   4. `supabase/migrations/20261230090000_groups_and_sharing.sql` (groups and sharing; needs step 2 first)
   5. Optional: `supabase/migrations/20261231090000_sharing_member_access.sql` (older; step 6 removes what it added, so it can be skipped)
   6. `supabase/migrations/20270101090000_live_screen_access.sql` (live screen access per section; switches off every old item share)
   7. Optional check: run `supabase/tests/live_access_rls.sql`. It creates throwaway test accounts inside a transaction, prints `ok …` for each of about 150 checks, ends with `ALL LIVE ACCESS CHECKS PASSED` and rolls everything back.
   8. `supabase/migrations/20270102090000_shared_cadasters.sql` (one cadaster list for everyone; copies in everyone's existing custom cadasters and leaves the old table as it is)
   9. `supabase/migrations/20270103090000_send_and_review.sql` (Send & review; needs step 6 first)
   10. `supabase/migrations/20270104090000_send_and_review_containers.sql` (whole folders, the single-locations list, district folders and notes books; needs step 9 first. If you ever run step 9 again, run this one again after it.)
   11. `supabase/migrations/20270105090000_saved_links.sql` (Notes → Links; needs step 6 first)
   12. Optional checks: `supabase/tests/shared_cadasters.sql` (ends with `ALL SHARED CADASTER CHECKS PASSED`), `supabase/tests/send_and_review.sql` (about 125 checks on single items, ends with `ALL SEND AND REVIEW CHECKS PASSED`), `supabase/tests/send_and_review_containers.sql` (about 90 checks on the folder, book and map scenario below, ends with `ALL SEND AND REVIEW CONTAINER CHECKS PASSED`) and `supabase/tests/saved_links.sql` (ends with `ALL SAVED LINK CHECKS PASSED`). All of them roll everything back.

   Until step 2 has run, the dashboard and the admin page show a "run the accounts migration" message.
2. **Keep sign-ups disabled:** Authentication → Sign In / Providers → turn off "Allow new users to sign up". Accounts are created only from `/admin`.
3. **Password policy:** leave Supabase at its default minimum of 6 characters with no character requirements (Authentication → Providers → Email). The app accepts any password of 6 to 72 characters.
4. **JWT signing keys (faster):** Project Settings → JWT Keys → migrate to asymmetric signing keys. The proxy then verifies sessions locally instead of calling Supabase on every page change.
5. **Region:** in Vercel → Project → Settings → Functions, set the function region closest to your Supabase project region (for example `fra1` for eu-central-1). This is the biggest single speed gain.
6. Optional: enable CAPTCHA (Cloudflare Turnstile is free) under Authentication → Attack Protection to slow down password guessing.

### Check that a normal user can't make themself super admin

Run this as a normal user (their access token) and confirm it fails or changes 0 rows:

```bash
curl -X PATCH "$SUPABASE_URL/rest/v1/profiles?user_id=eq.<their-id>" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer <their access token>" \
  -H "Content-Type: application/json" -d '{"role":"super_admin"}'
```

## Accounts and roles

- Two roles: **super admin** (manages accounts) and **user**. There is no admin tier.
- The super admin creates accounts at `/admin`, with a typed or a generated password. A generated password is shown **once**. Existing passwords are never shown, stored, sent or logged.
- **Password set by the admin:** at the next login the user can choose their own password or keep the one they were given.
- **Disabled accounts:** disabling signs the account out everywhere. A tab that is already open is blocked within **60 seconds**, the lifetime of the status cookie.
- **"Open as user":** the super admin can read and edit a user's data, with no time limit, until they tap Exit in the red banner. Every session is audited, and the user sees it under *My account → Administrator access*. Push subscriptions are never shared.
- **Export:** both the user and the super admin can export the user's data as a ZIP (`data.json` plus readable CSVs).
- **Import:** super admin only. An import only adds rows; it never overwrites anything.
- The last super admin can't be demoted, disabled or deleted, and a super admin can't demote or delete themself.

## Sharing (live screen access)

- **Per section, off by default.** The sections are Folders, Maps, Emails, Hot locations, Notes and Contacts. Each person decides only about their own data, under **Sharing → My access settings**.
- **Groups:** per group, either *Same for everyone* (six switches) or *Different per member* (tap a member to choose their sections). Switching back to *Same for everyone* first lists exactly who gains access. *Apply to people who join later* is off by default: new members then see nothing of yours until you tap *Include*. In *Different per member* new members always start with everything off.
- **Direct connections** (after accepting an invitation link) go in one direction each way: *What Sara can see of mine* and *What I can see of Sara's*. The inviter's switches travel with the invitation and can be changed later.
- **Viewing:** *Sharing → Shared with me* lists each person with a big button per section. It opens their real screens under `/sharing/view/<their id>/…`, read-only, with a teal frame, a "Viewing Anthony's Folders, read-only" banner and a 👁 tab title. Access is checked again on focus and every 30 seconds. When it ends, the page turns into "Access was removed" (the database already refuses the data on every request).
- **Read-only, enforced by the database.** The new policies only add SELECT. A viewer can't add, change or delete anything of the owner's, even by calling the API directly.
- **Map builder:** a viewer can draw a temporary map from the owner's places or open one of their saved maps. It is kept on the viewer's device; *Save to my account* saves it to the viewer's own account.
- **Copy to my account:** offered only when the owner ticks *Let them copy* for that group or person. It is available for folders, maps, hot locations and notes, never for contacts or emails.
- **Requests:** a viewer can *Request access* to a missing section. The owner approves or declines in *My access settings*. In a *Same for everyone* group, the owner chooses "Everyone in the group" or "Only this person" (which switches the group to *Different per member*). A declined request can be repeated after 24 hours. Each person can have at most 20 open requests.
- **Panic buttons:** *Turn everything off* (all groups and connections) and *Turn everything off in this group*.
- **Leaving or removal** (group), or **Disconnect** (direct), ends access in both directions at once. Group owners and group admins manage members only, never anyone's switches.
- **Never visible to anyone else:** push subscriptions, reminder times and delivery state, profiles and roles, admin pages, the audit log, invitations and grants. Reminders and push go only to the owner.
- **Disabled accounts:** a disabled owner's data disappears for everyone, and a disabled viewer sees nothing.
- **Administrators get no extra view.** In "Open as user" the super admin sees only that user's own data, never what others share with them, and can't change sharing for them. Sharing actions are logged in `sharing_events`, separate from the admin audit log.
- **Invitation links:**
  - Each link is 32 random bytes. Only its SHA-256 hash is stored, and the link is shown once.
  - Links expire after 1, 7 or 30 days.
  - A direct link works once and is locked to one account's email by default. A group link allows N uses or unlimited use until it expires.
  - Only Accept grants access. Invalid, expired, revoked or wrong-account links all get the same message, and 10 failed links in 15 minutes block that account for a while.
  - Links never create accounts; sign-ups stay disabled.
- **Group roles:** the owner renames, invites, removes, promotes group admins, transfers ownership and deletes the group. Group admins invite and remove plain members. Members see names only. Limits: 50 members per group, 20 groups owned, 20 pending invitations.
- **Invitation links always use the production address** (`NEXT_PUBLIC_APP_URL`, else Vercel's production domain), because deployment-specific `*.vercel.app` addresses are behind Vercel's login.
- No Supabase dashboard settings need to change for sharing.

## Shared cadasters

- Cadasters that aren't in the built-in list (`lib/areas.ts`) are one list for everyone. Any user can add one by typing it in a place's Cadaster field and choosing "Use as a new cadaster". At most 30 per user per day.
- Only the super admin can rename or delete one, under **Folders → Shared cadasters**. A rename updates every user's places that use the old name in that district, in one step. Renaming into a name that already exists merges the two. Deleting removes the name from the list, and places keep their text. Both actions are in the admin audit log.

## Notes: Books and Links

- **Notes** has two sections: **📖 Books** (the notes books, as before) and **🔗 Links**.
- **Links:** save a web link with a title. Tap the title to open it in a new tab, **📋 Copy** copies the address, **Delete** removes it (after a confirm). `https://` is added when it's missing; anything that isn't a web address is refused, by the app and by the database.
- Links are private like everything else. Someone you let view your Notes section sees them read-only (open and copy only). They're included in export, import and account deletion, and work in "Open as user" like the other data.

## Send & review (copies with change proposals)

This is a second, separate kind of sharing. Live screen access lets someone *look* at your real screens. A copy *gives* someone their own version of a folder, a notes book, a map…, and lets the two of you send each other changes to review.

**Example.** Anthony shares folder *F1* (4 places) with Sara: **Sharing → 📤 Share with a person → Sara → Send a copy they can edit and send back**, ticks F1, sends. Sara accepts in **Sharing → Received** and gets her own folder *F2* with the 4 places. She renames it, edits one place, deletes one, adds two, and taps **✏️ Send my changes**. Anthony opens **Review changes** and sees *"Folder name changed · 2 places added · 1 changed · 1 removed"*, with every change listed before/after. He ticks the rename and the 2 new places and taps **Accept selected**: F1 (same folder, same id) gets exactly those changes. **Reject** would leave F1 as it was. Either way Sara's F2 stays as she made it: two independent versions. A place Anthony added to F1 in the meantime is never shown as "removed" by Sara and is never deleted by accepting her changes.

- **What can be sent, with everything in it:**
  - **Folders:** regular folders, district folders (all your places in one district, whatever their folder) and the single-locations list, with all their places. The recipient always gets a new regular folder.
  - **Notes books** with their pages and each page's notes, tasks, links and reminders; and single notes pages.
  - **Saved maps** with their stops.
  - **Single items:** places, hot locations, email people (with their addresses) and contacts (with phones and emails, with a warning about other people's data).
- **Where:** **Sharing → 📤 Share with a person** is one wizard: (1) pick a person (only people you're connected with or share a group with; there is no search of all users), (2) choose *Let them view my screens (live)*, which shows that person's section switches, or *Send a copy they can edit and send back*, (3) browse and tick what to send (with search, up to 20 items) and add a message. **📨 Send a copy** on a folder, the single-locations list, a district folder, a book, a map or any single item, and **📨 Send…** on a list, lead to the same transfer.
- **Sharing tabs:** *Received* (copies sent to you, and changes to review), *Sent* (with each answer and its reason) and *Linked* (your linked copies) sit next to *Shared with me*, *My access settings* and *Groups*. Your receiving settings are at the bottom of *My access settings*.
- **Independent copies:** each copy belongs to its owner. Nobody gets read access to anyone's tables through this feature. Everything the other side needs travels inside the snapshot, and the snapshot never holds user ids, row ids, the map start position, links from map stops to your places, or reminder delivery state.
- **Matched by link, not by name:** when a copy is accepted, every child is paired with its origin (place ↔ place, page ↔ page, note ↔ note, stop ↔ stop) through opaque keys. A renamed place shows as *changed*, a new one as *added*, a deleted one as *removed*. The comparison is three-way against the last version you both had, so what you added yourself since is kept and never listed. A note moved to another page shows as *changed* ("moved from Day 1").
- **Review changes:** a summary at the top, then every difference with before/after and a checkbox (folder or book fields, and each place, page or note; long lists fold open per item, with *Tick all* per group):
  - **Accept all** applies every change onto your version (what you added yourself stays).
  - **Accept selected** applies only the ticked changes. Ticking a note added on a new page also ticks that page; ticking a page's removal also removes its notes.
  - **Reject** takes an optional reason, which the sender sees under **Sent**.
  - Accepting a removal deletes that place, page or note in your folder or book, so a confirmation lists exactly what will be deleted first.
  - If you changed the item after the proposal was made, the review warns you. Conflicting changes then show three versions: where they started, yours now, and theirs.
  - Applying is one database transaction. It re-validates every child with its field whitelist (phone numbers normalized, districts and cadasters in their usual spelling, new cadasters added to the shared list, every note on a page of the same book) and refuses to apply if the item changed since the screen was opened (another tab), so nothing is overwritten silently. Your folder or book keeps its id, so links, maps and other references keep working.
  - The single-locations list and district folders keep their fixed name: a rename isn't offered, and a place accepted into a district folder stays in that district (as a single location).
- **History:** every accepted change and every restore keeps the full version it replaced (the last 20 per item, for up to 90 days). **🕘 History → Restore this version** brings it back, deleted places, pages and notes included (they're re-created and paired again with the other copy). A restore also keeps the version it replaced, so it can be undone.
- **Unlink and delete:** either side can unlink, and both copies stay as plain items. Deleting your copy (a folder, a book, an item) ends the link and leaves the other copy untouched. Changes still waiting on an unlinked or deleted item are cancelled, with a message.
- **Expiry and withdraw:** what you send waits 30 days, and you can withdraw it until it's answered. An expired or withdrawn item can't be accepted or applied, and repeating an accept does nothing.
- **Limits:** 30 pending sends per sender, 50 pending per recipient, 10 sends to the same person per day, 5 change proposals per item and direction per day. Per snapshot: 256 KB for single items; 2 MB, 1000 places, 300 pages and 5000 notes for folders and books. A newer proposal replaces your previous pending one.
- **Your settings** (bottom of *My access settings*):
  - *Let people send me things* can be turned off completely.
  - Push notifications are opt-in, separately for "someone sent me something" and "someone sent me changes". They go only to the recipient's devices.
  - Per person, *Mute* (it still arrives, without a notification or badge) or *Block* (they can't send you anything). Every refusal gives the same neutral answer, so nobody can find out who blocked them.
- **Reminders:** a copied reminder keeps its text and time but stays off unless the recipient ticks "Turn on the reminders for me". It only ever fires for the person who owns that copy.
- **Disabled accounts** can't send or receive. What they sent, or what waits for them, is paused (hidden, and can't be accepted) until they're enabled again.
- **Administrators get no view** into transfers, proposals or history. In "Open as user" the copy tabs, the markers and the review screens are closed, and every action is refused. All actions are written to `sharing_events` under the real signed-in user.
