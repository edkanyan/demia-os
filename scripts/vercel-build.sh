#!/bin/sh
# Vercel build: migrate and seed over the direct (unpooled) connection, then build.
# The seed only runs when the demo organisation does not exist yet, so redeploys never duplicate data.
set -e
DIRECT="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
DATABASE_URL="$DIRECT" npx prisma migrate deploy
DATABASE_URL="$DIRECT" npx tsx prisma/seed.ts
DATABASE_URL="$DIRECT" npx tsx scripts/sync-roles.ts
npx next build
