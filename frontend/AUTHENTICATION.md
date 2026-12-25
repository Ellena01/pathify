# Pathify production authentication

Production origin: `https://pathify-iq.vercel.app`

## Root causes of the reported errors

- **Authentication is not configured for this deployment**: `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` was absent, empty, placeholder-valued, or invalid in the deployed browser/runtime build.
- **Failed to fetch**: the configured Supabase project could not be reached. Common causes are a placeholder/wrong project URL, a paused/deleted project, DNS/TLS failure, or an anon key belonging to another project.
- Environment changes do not update an existing Next.js client bundle. Redeploy after changing any `NEXT_PUBLIC_*` variable.

The deployed diagnostic at `/auth/status` compares server runtime configuration with the browser build and checks Supabase Auth and the required database prerequisites without exposing secrets.

## 1. Vercel project settings

Use these project settings for `Ellena01/pathify`:

- **Root Directory:** `frontend`
- **Framework Preset:** Next.js
- **Production Branch:** `main`
- **Node.js:** a version supported by the installed Next.js 16 release (Node 22 is recommended)

In **Project → Settings → Environment Variables**, set the following for **Production**. Add them to Preview/Development only when those environments should use the same Supabase project.

### Required for authentication

| Variable | Value | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The exact Supabase Project URL, for example `https://<project-ref>.supabase.co`; no `/rest/v1` or `/auth/v1` suffix | Public/build-time |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The public **anon** JWT or `sb_publishable_*` key from the same Supabase project | Public/build-time |
| `NEXT_PUBLIC_SITE_URL` | `https://pathify-iq.vercel.app` | Public/build-time |

### Required for the full secure application

| Variable | Value | Exposure |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | The service-role or secret key from the same project | **Server only; never `NEXT_PUBLIC_*`** |
| `CRON_SECRET` | A new random value, at least 32 hexadecimal characters | **Server only** |

Do not put a service-role JWT or `sb_secret_*` key in `NEXT_PUBLIC_SUPABASE_ANON_KEY`. If one was ever exposed, rotate it in Supabase before redeploying.

After saving variables, **redeploy Production**. Do not rely on the previous build.

## 2. Supabase project settings

Use the same project identified by `NEXT_PUBLIC_SUPABASE_URL`.

### Authentication → URL Configuration

- **Site URL:** `https://pathify-iq.vercel.app`
- **Redirect URLs:** add
  - `https://pathify-iq.vercel.app/auth/callback`
  - `https://pathify-iq.vercel.app/auth/reset-password`
- For local development, also add
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/auth/reset-password`
- Add an exact preview deployment callback only when testing a preview; do not use a broad wildcard in production.

### Authentication → Providers → Email

- Enable the **Email** provider.
- Keep **Allow new users to sign up** enabled.
- Choose the confirmation policy deliberately:
  - **Confirm email enabled:** configure a reliable custom SMTP provider in production. Supabase's default email sender has strict rate limits.
  - **Confirm email disabled:** registration creates a session immediately. The application redirects new users to onboarding.
- Passwords must meet the application minimum of 8 characters; a longer minimum can also be enforced in Supabase.

### Database

Apply the following in the Supabase SQL Editor in order on an existing project, after `supabase/schema.sql` and the earlier dated migrations documented in `supabase/README.md`:

1. `supabase/migrations/20261225_security_application_navigator.sql`
2. `supabase/migrations/20261225_catalog_sources_work_modes.sql`
3. `supabase/migrations/20261225_match_persistence_rpc.sql`
4. `supabase/migrations/20261225_opportunity_dedupe_fingerprint.sql`
5. `supabase/migrations/20261225_auth_readiness.sql`

Registration depends on the `on_auth_user_created` trigger on `auth.users`, which invokes `public.handle_new_user()`. Profiles are created in PostgreSQL, not fabricated in the browser. RLS must restrict `user_profiles` to `auth.uid() = id`; database-owned identity, passport, account type, and administrator fields are not user-editable.

The readiness migration adds `public.auth_readiness()`, a non-destructive function returning only booleans. It exposes no users or credentials.

## 3. Production verification

After Vercel shows a successful deployment of the latest `main` commit:

1. Open `https://pathify-iq.vercel.app/auth/status`.
2. Confirm the commit equals the current `main` SHA, Auth status is `ready`, database status is `ready`, browser build configuration is valid, and required actions is empty.
3. Open `https://pathify-iq.vercel.app/api/auth/status` for the same machine-readable result.
4. Register a real dedicated test account at `/signup`; confirm email if required.
5. Sign in at `/login` and verify redirect to the correct dashboard or onboarding.
6. Reload the dashboard and open a second page to verify persistent cookie sessions.
7. Request a password reset, use the real email link, set a new password, and sign in with it.
8. Sign out from the sidebar and confirm protected routes redirect to `/login`.
9. Confirm `Sign out all sessions` from settings only when all other sessions should be revoked.

A successful local build or mocked test does not prove these live Supabase flows. Record any production error exactly as displayed.
