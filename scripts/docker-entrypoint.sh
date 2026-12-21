#!/usr/bin/env bash
set -euo pipefail

echo "==> [Docker Entrypoint] Starting NEPSE Workbench (isolated local stack)..."
mkdir -p /app/data

# If host bind-mounted an empty ./data directory, restore the baked seed bundle first
if [[ ! -f /app/data/nepse.sqlite && ! -f /app/data/nepse.sqlite.gz && -f /app/seed/nepse.sqlite.gz ]]; then
  echo "    Empty /app/data detected — copying bundled snapshot from /app/seed/nepse.sqlite.gz..."
  cp -f /app/seed/nepse.sqlite.gz /app/data/nepse.sqlite.gz
  if [[ -f /app/seed/nepse.sqlite.gz.sha256 ]]; then
    cp -f /app/seed/nepse.sqlite.gz.sha256 /app/data/nepse.sqlite.gz.sha256
  fi
fi

# Unpack gzip snapshot into /app/data/nepse.sqlite when missing
if [[ ! -f /app/data/nepse.sqlite && -f /app/data/nepse.sqlite.gz ]]; then
  echo "    Unpacking /app/data/nepse.sqlite.gz -> /app/data/nepse.sqlite..."
  gunzip -c /app/data/nepse.sqlite.gz > /app/data/nepse.sqlite.tmp
  mv -f /app/data/nepse.sqlite.tmp /app/data/nepse.sqlite
fi

# Apply Prisma migrations and auto-populate LOCAL Docker PostgreSQL when empty
if [[ -n "${DATABASE_URL:-}" ]]; then
  echo "    Applying Prisma migrations to local PostgreSQL..."
  MIGRATED=0
  for i in $(seq 1 20); do
    if npx prisma migrate deploy; then
      echo "    Local PostgreSQL migrations up to date."
      MIGRATED=1
      break
    fi
    echo "    Waiting for local PostgreSQL ($i/20)..."
    sleep 2
  done

  if [[ "$MIGRATED" -eq 1 && -f /app/data/nepse.sqlite && "${PG_AUTO_SEED_FROM_SQLITE:-true}" != "false" ]]; then
    PG_SYMBOLS="$(node -e "
      import('pg').then(async ({ default: pg }) => {
        const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
        try {
          const r = await pool.query('SELECT COUNT(*)::int AS cnt FROM symbols');
          console.log(r.rows[0]?.cnt ?? 0);
        } catch {
          console.log(0);
        } finally {
          await pool.end();
        }
      }).catch(() => console.log(0));
    " 2>/dev/null | tail -n1 | tr -d '[:space:]')"
    if [[ "${PG_SYMBOLS:-0}" == "0" ]]; then
      echo "    Local PostgreSQL is empty — populating all tables from /app/data/nepse.sqlite..."
      npx tsx scripts/sync-sqlite-to-postgres.ts --full --batch-size=500 --no-verify || \
        echo "    [WARN] Initial SQLite -> Postgres seed exited non-zero; server will retry in background."
    else
      echo "    Local PostgreSQL already populated (${PG_SYMBOLS} symbols)."
    fi
  fi
fi

echo "    Launching server on port ${PORT:-3000}..."
exec ./node_modules/.bin/tsx server.ts
