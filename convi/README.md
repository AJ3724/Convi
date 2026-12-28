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
   5. `supabase/migrations/20261231090000_sharing_member_access.sql` (lets a group owner or group admin hide a group share from one member)
   6. Optional check: run `supabase/tests/sharing_rls.sql`. It creates throwaway test accounts inside a transaction, prints `ok …` for each of about 110 checks, ends with `ALL SHARING CHECKS PASSED` and rolls everything back.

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

## Sharing

- Nothing is shared by default. Use the 👥 **Share** button on a notes book, folder, district, the single locations, a saved map, hot locations, contacts or emails. Everything else lives under **Sharing** on the dashboard: *Shared with me*, *I share* and *Groups*.
- People see the owner's live data, never a copy. Revoking, an expiry, the owner deleting the item, leaving a group or being removed from it, or either account being disabled ends access on the next request. Open screens check again on focus and every minute.
- **View only** by default. **Can edit** exists for books (pages and notes, but not reminders) and folders (places). Editors can't rename or delete the book or folder, can't move things out of it, and what they add belongs to the owner.
- **Copy to my account** works only when the owner ticks it. It is never offered for contacts or emails, which hold other people's details and need an extra confirmation before sharing.
- **Invitation links:**
  - Each link is 32 random bytes. Only its SHA-256 hash is stored, and the link is shown once.
  - Links expire after 1, 7 or 30 days.
  - A direct link works once and is locked to one account's email by default. A group link allows N uses or unlimited use until it expires.
  - Opening a link shows who invites and what is shared, and only Accept grants access.
  - Invalid, expired, revoked or wrong-account links all get the same message.
  - 10 failed links in 15 minutes block that account for a while.
  - Links never create accounts; sign-ups stay disabled.
- **Groups:**
  - The owner can rename the group, invite, remove members, promote group admins, transfer ownership and delete it.
  - Group admins can invite and remove plain members.
  - Members see names only.
  - Limits: 50 members per group, 20 groups owned, 20 pending invitations and 300 active shares per user.
- **Recipients can't re-share.** Only the owner of an item can create a share for it.
- **Administrators get no view into sharing.** In "Open as user" the super admin sees only that user's own data, never what others share with them, and can't create or answer shares for them. Sharing actions are logged in `sharing_events`, separate from the admin audit log.
- **Reminders and push notifications are never shared.** Recipients can see a reminder's time in a shared book, but notifications go only to the owner's devices.
- **Groups:** the owner or a group admin can hide any group share from one member: in the group, under *What the group can see*, tap the member's name. The person who shared the item can do the same. Everyone else keeps access.
- **Share several things at once:** use *Sharing → Share with a person* to send one invitation (or share directly with someone you already know), and *Share my things with this group* inside a group. Members see these items as soon as they join.
- **Invitation links always use the production address.** A deployment-specific `*.vercel.app` address (with a random part) is protected by Vercel's Deployment Protection, so visitors see "Log in to Vercel". Open Convi on its production domain, or set `NEXT_PUBLIC_APP_URL`.
- No Supabase dashboard settings need to change for sharing.
