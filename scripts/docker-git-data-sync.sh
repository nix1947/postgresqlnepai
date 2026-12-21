#!/usr/bin/env bash
# Sidecar container script: periodically pulls latest data/nepse.sqlite.gz from GitHub CI
# and syncs it into the LOCAL Docker PostgreSQL database ONLY.
# Does NOT touch Cloud Prisma.io or overwrite code inside the running app container.

set -euo pipefail

REPO_URL="${GIT_SYNC_REPO_URL:-}"
BRANCH="${GIT_SYNC_BRANCH:-main}"
INTERVAL="${GIT_SYNC_INTERVAL_SEC:-900}" # 15 minutes default
WORK_DIR="/tmp/git-sync-repo"
DATA_DIR="/app/data"
LAST_SHA_FILE="$DATA_DIR/.last_git_sync_sha256"

if [[ -z "$REPO_URL" ]]; then
  echo "[git-sync] GIT_SYNC_REPO_URL is empty — sleeping idle. Set GIT_SYNC_REPO_URL in .env.docker to enable auto data pull."
  while true; do sleep 3600; done
fi

# Guard against accidentally targeting an external cloud DB from this local sidecar
if [[ "${DATABASE_URL:-}" == *"prisma.io"* || "${DATABASE_URL:-}" == *"accelerate"* ]]; then
  echo "[git-sync] SAFETY STOP: DATABASE_URL points to Cloud Prisma! This sidecar only syncs to local Docker Postgres."
  exit 1
fi

echo "[git-sync] Watching $REPO_URL ($BRANCH) every ${INTERVAL}s (LOCAL Postgres only)..."

while true; do
  if [[ ! -d "$WORK_DIR/.git" ]]; then
    echo "[git-sync] Initial shallow clone..."
    rm -rf "$WORK_DIR"
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$WORK_DIR" || true
  else
    git -C "$WORK_DIR" fetch --depth 1 origin "$BRANCH" && \
      git -C "$WORK_DIR" reset --hard "origin/$BRANCH" || true
  fi

  GZ_FILE="$WORK_DIR/data/nepse.sqlite.gz"
  SHA_FILE="$WORK_DIR/data/nepse.sqlite.gz.sha256"

  if [[ -f "$GZ_FILE" ]]; then
    NEW_HASH=""
    if [[ -f "$SHA_FILE" ]]; then
      NEW_HASH="$(awk '{print $1}' "$SHA_FILE" | head -n1)"
    else
      NEW_HASH="$(sha256sum "$GZ_FILE" | awk '{print $1}')"
    fi
    OLD_HASH="$(cat "$LAST_SHA_FILE" 2>/dev/null || true)"

    if [[ -n "$NEW_HASH" && "$NEW_HASH" != "$OLD_HASH" ]]; then
      echo "[git-sync] New NEPSE snapshot detected (${NEW_HASH:0:12}...) — updating local volume..."
      cp -f "$GZ_FILE" "$DATA_DIR/nepse.sqlite.gz.tmp"
      mv -f "$DATA_DIR/nepse.sqlite.gz.tmp" "$DATA_DIR/nepse.sqlite.gz"

      gunzip -c "$DATA_DIR/nepse.sqlite.gz" > "$DATA_DIR/nepse.sqlite.next"
      mv -f "$DATA_DIR/nepse.sqlite.next" "$DATA_DIR/nepse.sqlite"

      echo "[git-sync] Syncing new SQLite data into LOCAL Docker PostgreSQL..."
      if npx tsx scripts/sync-sqlite-to-postgres.ts --deploy-schema; then
        echo "$NEW_HASH" > "$LAST_SHA_FILE"
        echo "[git-sync] Local SQLite + Local PostgreSQL synced successfully!"
      else
        echo "[git-sync] WARNING: Postgres sync failed; will retry next cycle."
      fi
    else
      echo "[git-sync] Snapshot already up to date (${NEW_HASH:0:12})."
    fi
  else
    echo "[git-sync] No data/nepse.sqlite.gz found in repo yet."
  fi

  sleep "$INTERVAL"
done
