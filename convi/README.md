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
