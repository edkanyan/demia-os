# DEMIA OS

Company operating system for DEMIA, a Yerevan womenswear atelier. One place for collections, product development, purchasing, production, inventory, sales, finance and decisions — built from the DEMIA OS PRD v1.0 (master spec) with the visual identity of the DEMIA storefront.

**Status:** Phases 0–3 (the operational MVP) are implemented with persisted data, real calculations and tests. Phases 4–5 are flagged as *Planned* in the app and are not simulated. See [docs/COMPLETION.md](docs/COMPLETION.md).

## Stack

Next.js 15 (App Router, server actions) · React 19 · TypeScript 5 · PostgreSQL 16 · Prisma 6 · Tailwind CSS 4 · zod · decimal.js · Vitest · Playwright (E2E)

## Setup

Requirements: Node 20+ and PostgreSQL 16.

```bash
npm install
cp .env.example .env                  # then edit DATABASE_URL / TEST_DATABASE_URL

# create the databases (example for a local superuser)
createuser demia -P                   # password: demia (dev only)
createdb -O demia demia_os
createdb -O demia demia_os_test

npx prisma migrate deploy             # schema + integrity constraints + append-only triggers
npm run db:seed                       # synthetic DEMO organisation (skips if it already exists)
npm run dev                           # http://localhost:3000
```

### Demo logins

All demo users share the password `demia-demo-2026`. They exist only in the synthetic *Demia Demo* organisation; every demo record is marked **DEMO** in the UI.

| Email | Role |
| --- | --- |
| ceo@demia.demo | CEO / founder |
| creative@demia.demo | Creative director |
| designer@demia.demo | Designer |
| production@demia.demo | Production & sourcing |
| merch@demia.demo | Merchandiser |
| finance@demia.demo | Finance |
| store@demia.demo | Store manager (scoped to the Yerevan store) |
| admin@demia.demo | System administrator |

Change or remove these accounts before any real data is loaded.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build && npm start` | Production build and server |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Unit + integration tests (uses `TEST_DATABASE_URL`; the database name must end in `_test` and is wiped) |
| `npm run test:e2e` | Browser workflows against a running, seeded app (`BASE_URL`, `CHROME_PATH`) |
| `npm run db:migrate` | Create/apply a migration in development |
| `npm run db:seed` | Load the demo organisation |
| `npm run db:sync-roles` | Re-apply the role → permission matrix to existing organisations |

## Deployment & rollback

1. Provision PostgreSQL 16 with daily backups and point-in-time recovery. Set `DATABASE_URL`, `STORAGE_DIR` (persistent private volume) and `NODE_ENV=production`.
2. `npm ci && npx prisma migrate deploy && npm run build && npm start` behind HTTPS (cookies are `Secure` in production).
3. Do **not** run `db:seed` against a production database.
4. Rollback: redeploy the previous build. Migrations are additive; if one must be reverted, restore the pre-deploy backup — the ledger and audit tables are append-only by design and are never edited in place.

## Deploying on Vercel under braind.am/demia-os

1. Vercel › Add New › Project › import `edkanyan/demia-os` (framework Next.js; `vercel.json` sets the build command).
2. Project › Storage › create a Postgres database (Neon or Prisma Postgres) and connect it; it adds `DATABASE_URL` (direct connection, used for migrations and the app).
3. Project › Settings › Environment Variables: `NEXT_PUBLIC_BASE_PATH=/demia-os`, `ALLOWED_ORIGINS=braind.am,www.braind.am`, `DEMO_PASSWORD=<shared password>`.
4. Deploy. The build migrates the database, seeds the demo organisation once, then builds. Check `https://<project>.vercel.app/demia-os`.
5. In the braind-website Vercel project set `DEMIA_OS_ORIGIN=https://<project>.vercel.app` and redeploy; braind.am then forwards `/demia-os/*` to this app.

Document uploads are switched off on Vercel until object storage is connected (serverless disks are not persistent).

## Documentation

- [Architecture, data model and conventions](docs/ARCHITECTURE.md)
- [Module completion matrix, assumptions and limitations](docs/COMPLETION.md)
