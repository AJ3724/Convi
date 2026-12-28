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
| VAPID / reminder variables | unchanged |

## Supabase setup (manual, one time)

1. **Run the migrations** in the SQL editor, in this order (each one can be run again safely):
   1. `supabase/migrations/20261228120000_single_locations_custom_cadasters.sql`
   2. `supabase/migrations/20261229090000_roles_and_accounts.sql`
   3. Optional, for speed: `supabase/migrations/20261229090100_optional_indexes.sql` (adds indexes only and skips missing tables)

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
