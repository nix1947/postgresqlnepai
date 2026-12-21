#!/usr/bin/env bash
set -euo pipefail

echo "==> [Docker Entrypoint] Starting NEPSE Workbench (isolated local stack)..."
mkdir -p /app/data

# If local SQLite file does not exist yet, unpack bundled gzip snapshot when available
if [[ ! -f /app/data/nepse.sqlite && -f /app/data/nepse.sqlite.gz ]]; then
  echo "    Unpacking initial /app/data/nepse.sqlite.gz -> /app/data/nepse.sqlite..."
  gunzip -c /app/data/nepse.sqlite.gz > /app/data/nepse.sqlite.tmp
  mv -f /app/data/nepse.sqlite.tmp /app/data/nepse.sqlite
fi

# Always apply Prisma migrations to the LOCAL Docker PostgreSQL database (never touches Cloud Prisma)
if [[ -n "${DATABASE_URL:-}" ]]; then
  echo "    Applying Prisma migrations to local PostgreSQL..."
  for i in $(seq 1 20); do
    if npx prisma migrate deploy; then
      echo "    Local PostgreSQL migrations up to date."
      break
    fi
    echo "    Waiting for local PostgreSQL ($i/20)..."
    sleep 2
  done
fi

echo "    Launching server on port ${PORT:-3000}..."
exec ./node_modules/.bin/tsx server.ts
