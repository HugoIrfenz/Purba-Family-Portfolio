# Purba Sidagambir — Family Archive

A mobile-friendly family-tree application with a public landing page, a server-verified family gate, and a private administration workflow.

The repository contains application source and synthetic tests only. The real member dataset, gate answer key, private photos, local forms, and credentials are intentionally excluded.

## Modes

- **Local mode:** open `index.html` directly from disk. `boot.js` loads the ignored `data/family.js` file and keeps data in this browser. This is convenient for private data entry, but its demo login is not production authentication.
- **Remote mode:** the public build loads `remote.js`. Vercel API routes authorize every family, photo, and admin request. Supabase stores the private dataset, Google Auth identities, gate challenges, and private photos.

For an empty local development tree, copy `data/family.example.js` to `data/family.js`. Do not commit that copy if it contains real information.

## Development checks

Requirements: Node.js 20 or newer.

```bash
npm install
npm test
npm run check:public
npm run build
```

`npm test` uses fictional fixtures. `npm run check:public` additionally reads the ignored local dataset when present, derives sensitive literals in memory, and scans the public source and `dist/` without printing those literals. Run it on the private workstation before every push. The generated `dist/` directory is ignored.

To validate the private migration files without credentials or network access:

```bash
node tools/migrate-to-supabase.mjs --dry-run
```

## Supabase setup

1. Create a Supabase project.
2. Run `supabase/schema.sql` in the Supabase SQL editor. It creates the private state, admin allowlist, gate tables, and the private `family-photos` bucket. Direct anon/authenticated table privileges are revoked; the server API uses the service-role key.
3. Enable the Google provider in Supabase Auth and configure its Google Cloud OAuth client.
4. Add the exact deployed callback URL to both Google Cloud and Supabase:

   ```text
   https://YOUR_APP_ORIGIN/api/auth/google/callback
   ```

5. Create `.env.local` from `.env.example` on the private workstation. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_APP_URL`, and `ADMIN_SEED_JSON`. Use real Google emails only in that ignored file; never paste the service-role key into chat or commit it.
6. Run the schema before migrating, then run:

   ```bash
   npm run migrate
   ```

The migration reads the ignored local dataset, uploads supported private photos, and stores gate answers only in Supabase. It does not migrate passwords. Rerunning it does not intentionally unlink existing Auth users. Back up the Supabase project before running a migration against an already-populated project.

## Vercel deployment

Import the repository into Vercel. `vercel.json` runs `node tools/build-public.mjs` and publishes `dist/`; API routes remain serverless functions. Keep `.vercelignore` in the repository: Vercel source uploads can include local files that Git ignores, and this file explicitly excludes private datasets, forms, photos, local tests, and env files. Run a no-upload `vercel deploy --dry` and inspect its file list before deploying from a private workstation.

Set these environment variables in Vercel:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`)
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; never expose it with a `VITE_`, `NEXT_PUBLIC_`, or similar public prefix)
- `PUBLIC_APP_URL` — the exact site origin, such as `https://your-project.vercel.app`, without a trailing path

The first deployment can use the free `*.vercel.app` subdomain. A custom domain is optional; Cloudflare DNS/proxy can be used after a domain is registered, but Cloudflare does not itself provide a free custom domain. EU.org is a free, manually approved subdomain option with potentially slow review.

## Authorization model

- The public bootstrap returns only branding and aggregate counts.
- `/api/family` requires an HttpOnly gate session or an approved admin session.
- Gate questions and accepted answers stay in Supabase. Challenges expire, have attempt limits, and use optimistic state checks.
- Admins sign in through Google. An allowlisted email must be verified and linked to the matching Auth user.
- `super_admin` can edit directly and review requests. `admin` can only propose changes and see their own requests.
- Member mutations are individual commands with a family-state version check. Approval applies the member change and reviews the request in the same state update.
- Photos are private and downloaded through an authorized proxy. Living people's locations are intended to remain city-level; detailed addresses and WhatsApp details should not be made public.

These controls still require a real Supabase/Vercel deployment and browser end-to-end testing before being treated as production-verified.
