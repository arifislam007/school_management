#!/bin/sh
set -e

echo "Applying database migrations..."
./node_modules/.bin/prisma migrate deploy

if [ "${SEED_ON_START:-true}" = "true" ]; then
  echo "Running seed (safe to repeat)..."
  ./node_modules/.bin/ts-node --transpile-only prisma/seed.ts
fi

echo "Starting API..."
exec node dist/main.js
