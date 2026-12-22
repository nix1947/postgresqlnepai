#!/usr/bin/env bash
# Smart auto-pull + auto-rebuild + health-check updater for NEPSE Workbench Docker stack.
# Safe by design:
#   - Compares local HEAD vs origin/<branch>; skips immediately when no new commits exist.
#   - Uses --ff-only so local uncommitted changes are never overwritten.
#   - Skips slow Docker rebuild when ONLY data/, docs/, *.md, or .github/ changed.
#   - Rebuilds/restarts only `app` and `git-sync` — PostgreSQL & volumes stay untouched!
#   - Guards against overlapping runs with a lock directory.
#
# Usage:
#   bash scripts/docker-auto-update.sh                  # One check + pull + rebuild if needed
#   bash scripts/docker-auto-update.sh --force          # Rebuild even if HEAD is unchanged
#   bash scripts/docker-auto-update.sh --after-pull     # Rebuild after a manual `git pull` (ORIG_HEAD..HEAD)
#   bash scripts/docker-auto-update.sh --install-cron 5 # Auto-check every 5 minutes via crontab
#   bash scripts/docker-auto-update.sh --uninstall-cron # Remove the crontab entry
#   bash scripts/docker-auto-update.sh --install-hook   # Install .git/hooks/post-merge for manual `git pull`

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

ENV_FILE="${ENV_FILE:-.env.docker}"
COMPOSE_FILES=(-f docker-compose.yml -f docker-compose.prod.yml)
LOG_FILE="${AUTO_UPDATE_LOG:-$APP_DIR/data/auto-update.log}"
LOCK_DIR="/tmp/nepse-docker-auto-update.lock"
CRON_TAG="# nepse-workbench-auto-update"
ACTION="${1:-run}"
CRON_MINS="${2:-5}"

mkdir -p "$APP_DIR/data"

log() {
  local line="[$(date '+%Y-%m-%d %H:%M:%S')] $*"
  echo "$line" | tee -a "$LOG_FILE"
}

if [[ "$ACTION" == "--install-cron" ]]; then
  if ! [[ "$CRON_MINS" =~ ^[0-9]+$ ]] || [[ "$CRON_MINS" -lt 1 || "$CRON_MINS" -gt 59 ]]; then
    echo "ERROR: interval must be between 1 and 59 minutes (got '$CRON_MINS')."
    exit 1
  fi
  if ! command -v crontab >/dev/null 2>&1; then
    echo "ERROR: crontab command not found on this machine. Install cron or run manually."
    exit 1
  fi
  CRON_CMD="*/${CRON_MINS} * * * * cd \"$APP_DIR\" && /usr/bin/env bash \"$APP_DIR/scripts/docker-auto-update.sh\" >> \"$LOG_FILE\" 2>&1 ${CRON_TAG}"
  (crontab -l 2>/dev/null | grep -v "$CRON_TAG" || true; echo "$CRON_CMD") | crontab -
  log "Installed auto-update cron (every ${CRON_MINS} min). Logs: $LOG_FILE"
  exit 0
fi

if [[ "$ACTION" == "--uninstall-cron" ]]; then
  if command -v crontab >/dev/null 2>&1; then
    (crontab -l 2>/dev/null | grep -v "$CRON_TAG" || true) | crontab -
    log "Removed auto-update cron entry."
  fi
  exit 0
fi

if [[ "$ACTION" == "--install-hook" ]]; then
  if [[ ! -d "$APP_DIR/.git/hooks" ]]; then
    echo "ERROR: $APP_DIR is not a git repository."
    exit 1
  fi
  HOOK_PATH="$APP_DIR/.git/hooks/post-merge"
  cat > "$HOOK_PATH" <<EOF
#!/usr/bin/env bash
# Auto-installed by scripts/docker-auto-update.sh
# Automatically rebuilds & restarts Docker app after a manual \`git pull\`.
exec /usr/bin/env bash "$APP_DIR/scripts/docker-auto-update.sh" --after-pull
EOF
  chmod +x "$HOOK_PATH"
  log "Installed git post-merge hook at $HOOK_PATH. Every \`git pull\` will now auto-rebuild Docker if code changed."
  exit 0
fi

# Prevent overlapping runs
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  exit 0
fi
trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT

if ! command -v docker >/dev/null 2>&1; then
  log "ERROR: docker not found."
  exit 1
fi

ENV_ARGS=()
if [[ -f "$ENV_FILE" ]]; then
  ENV_ARGS=(--env-file "$ENV_FILE")
fi

APP_PORT="$(grep -E '^APP_PORT=' "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- || true)"
APP_PORT="${APP_PORT:-3000}"

dc() {
  docker compose "${COMPOSE_FILES[@]}" "${ENV_ARGS[@]}" "$@"
}

needs_rebuild() {
  local old_sha="$1"
  local new_sha="$2"
  if [[ -z "$old_sha" || "$old_sha" == "$new_sha" ]]; then
    return 1
  fi
  local changed
  changed="$(git diff --name-only "$old_sha" "$new_sha" || true)"
  if [[ -z "$changed" ]]; then
    return 1
  fi
  # Rebuild only when something outside data/, docs/, .github/, and *.md changed
  local code_changes
  code_changes="$(echo "$changed" | grep -vE '^(data/|docs/|\.github/|.*\.md$)' || true)"
  if [[ -n "$code_changes" ]]; then
    return 0
  fi
  return 1
}

rebuild_and_verify() {
  log "Rebuilding and restarting Docker services (app, git-sync) — PostgreSQL volume stays untouched..."
  if dc up -d --build app git-sync; then
    local ok=0
    for _ in $(seq 1 30); do
      if curl -fsS "http://127.0.0.1:${APP_PORT}/healthz" >/dev/null 2>&1; then
        ok=1
        break
      fi
      sleep 2
    done
    if [[ "$ok" -eq 1 ]]; then
      log "SUCCESS: App rebuilt and healthy on port ${APP_PORT}."
      docker image prune -f >/dev/null 2>&1 || true
    else
      log "WARNING: Container started, but /healthz did not respond yet on port ${APP_PORT}."
    fi
  else
    log "ERROR: docker compose build/up failed!"
    exit 1
  fi
}

if [[ "$ACTION" == "--force" ]]; then
  log "Manual --force rebuild requested."
  rebuild_and_verify
  exit 0
fi

if [[ "$ACTION" == "--after-pull" ]]; then
  OLD_SHA="$(git rev-parse --verify ORIG_HEAD 2>/dev/null || echo "")"
  NEW_SHA="$(git rev-parse --verify HEAD 2>/dev/null || echo "")"
  if [[ -n "$OLD_SHA" && "$OLD_SHA" != "$NEW_SHA" ]]; then
    if needs_rebuild "$OLD_SHA" "$NEW_SHA"; then
      log "Post-merge detected code changes (${OLD_SHA:0:7} -> ${NEW_SHA:0:7})."
      rebuild_and_verify
    else
      log "Post-merge: only data/docs changed (${OLD_SHA:0:7} -> ${NEW_SHA:0:7}) — skipping Docker rebuild."
    fi
  fi
  exit 0
fi

# Default: fetch + pull + rebuild if code changed
BRANCH="${AUTO_UPDATE_BRANCH:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")}"
if [[ -z "$BRANCH" || "$BRANCH" == "HEAD" ]]; then
  BRANCH="main"
fi

if ! git fetch --quiet origin "$BRANCH"; then
  log "WARNING: git fetch origin $BRANCH failed (check network/auth)."
  exit 1
fi

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"

if [[ "$LOCAL_SHA" == "$REMOTE_SHA" ]]; then
  exit 0
fi

log "New commit(s) detected on origin/$BRANCH (${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7}). Pulling..."
if ! git pull --ff-only origin "$BRANCH"; then
  log "ERROR: git pull --ff-only failed (resolve local edits or diverged branch manually)."
  exit 1
fi

if needs_rebuild "$LOCAL_SHA" "$REMOTE_SHA"; then
  rebuild_and_verify
else
  log "Only data/docs/workflow files changed — skipping Docker image rebuild."
fi
