# GenPost Application (`genpost/`)

This folder contains the Next.js App Router web app, API routes, database schema, and Trigger.dev background worker for GenPost.

## Key Docs

- [**Main README**](../README.md) — Overview and tech stack.
- [**How It Works**](../how_it_works.md) — Plain-English guide to pages, reply rules, X v2 media uploads, Amnesia memory, and pay-as-you-go billing.
- [**Setup Guide (`SETUP.md`)**](./SETUP.md) — Step-by-step environment, database, and deployment setup.

---

## Folder Map

- `app/` — Pages (`/`, `/login`, `/signup`, `/dashboard`, `/dashboard/reply`, `/dashboard/new`, `/dashboard/connect-x`, `/dashboard/settings`) and API routes (`app/api/**`).
- `components/` — Shared UI components (`Logo`, `PublicNav`, `AuthShell`).
- `lib/` — Core helpers (`amnesia.ts`, `auth.ts`, `cloudinary.ts`, `crypto.ts`, `db.ts`, `gemini.ts`, `geo.ts`, `reply-rules.ts`, `x-oauth.ts`, `x-publish.ts`).
- `trigger/` — Trigger.dev scheduled task (`publish-scheduled-posts.ts`).
- `neon/` — Postgres schema (`schema.sql`) and media tables (`migration.sql`).

---

## Quick Dev Commands

Run these inside `genpost/`:

```bash
# 1. Install dependencies
npm install

# 2. Start the Next.js dev server
npm run dev

# 3. Run the Trigger.dev worker locally
npx trigger.dev@latest dev

# 4. Deploy the Trigger.dev worker to production
npx trigger.dev@latest deploy
```
