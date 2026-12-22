#!/usr/bin/env bash
# Simple start/stop manager for NEPSE Workbench Docker stack (built-in local PostgreSQL 17).
#
# Usage:
#   ./scripts/docker-ctl.sh start      # Start all containers in background
#   ./scripts/docker-ctl.sh stop       # Stop containers (ALL local data stays safe!)
#   ./scripts/docker-ctl.sh restart    # Restart running containers
#   ./scripts/docker-ctl.sh build      # Rebuild image & start containers
#   ./scripts/docker-ctl.sh update     # git pull + rebuild & restart
#   ./scripts/docker-ctl.sh status     # Show container status & access URLs
#   ./scripts/docker-ctl.sh logs       # Follow live logs (Ctrl+C to exit)
#   ./scripts/docker-ctl.sh health        # Check app /healthz endpoint
#   ./scripts/docker-ctl.sh auto-on [min] # Enable cron auto-pull & auto-rebuild (default: every 5 min)
#   ./scripts/docker-ctl.sh auto-off      # Disable cron auto-pull & auto-rebuild
#   ./scripts/docker-ctl.sh auto-hook     # Install git hook so manual `git pull` auto-rebuilds
#   ./scripts/docker-ctl.sh auto-run      # Run one check/pull/rebuild cycle right now
#   ./scripts/docker-ctl.sh auto-logs     # View auto-update log

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

COMPOSE_FILES=(-f docker-compose.yml -f docker-compose.prod.yml)
ENV_FILE=".env.docker"

if [[ ! -f "$ENV_FILE" ]]; then
  if [[ -f "docker.env.example" ]]; then
    cp docker.env.example "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "Created $ENV_FILE from docker.env.example (edit LOCAL_PG_PASSWORD for production!)."
  else
    echo "WARNING: $ENV_FILE not found — falling back to docker-compose defaults."
  fi
fi

ENV_ARGS=()
if [[ -f "$ENV_FILE" ]]; then
  ENV_ARGS=(--env-file "$ENV_FILE")
fi

# Read APP_PORT / APP_BIND for friendly URL output without printing secrets
APP_PORT="$(grep -E '^APP_PORT=' "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- || true)"
APP_PORT="${APP_PORT:-3000}"
APP_BIND="$(grep -E '^APP_BIND=' "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- || true)"
APP_BIND="${APP_BIND:-127.0.0.1}"

dc() {
  docker compose "${COMPOSE_FILES[@]}" "${ENV_ARGS[@]}" "$@"
}

print_urls() {
  local ip
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  echo ""
  echo "Local URL : http://127.0.0.1:${APP_PORT}"
  if [[ "$APP_BIND" == "0.0.0.0" && -n "$ip" ]]; then
    echo "LAN URL   : http://${ip}:${APP_PORT}"
  elif [[ "$APP_BIND" == "127.0.0.1" ]]; then
    echo "Note      : Bound to 127.0.0.1 only. Set APP_BIND=0.0.0.0 in .env.docker for LAN access."
  fi
}

ACTION="${1:-help}"

case "$ACTION" in
  start)
    if ! docker image inspect nepse-workbench:local >/dev/null 2>&1; then
      echo "==> Local image not built yet — building nepse-workbench:local first..."
      dc up -d --build
    else
      echo "==> Starting NEPSE Workbench (with local PostgreSQL 17)..."
      dc up -d
    fi
    dc ps
    print_urls
    ;;
  build)
    echo "==> Building and starting NEPSE Workbench..."
    dc up -d --build
    dc ps
    print_urls
    ;;
  update)
    echo "==> Pulling latest code, rebuilding, and restarting..."
    git pull
    dc up -d --build
    dc ps
    print_urls
    ;;
  stop)
    echo "==> Stopping NEPSE Workbench (volumes & local data preserved)..."
    dc down
    ;;
  restart)
    echo "==> Restarting NEPSE Workbench..."
    dc restart
    dc ps
    print_urls
    ;;
  status)
    dc ps
    print_urls
    ;;
  logs)
    dc logs -f --tail=100
    ;;
  health)
    if curl -fsS "http://127.0.0.1:${APP_PORT}/healthz"; then
      echo ""
      echo "OK: App is healthy on port ${APP_PORT}."
    else
      echo "ERROR: App health check failed on port ${APP_PORT}."
      exit 1
    fi
    ;;
  auto-on)
    bash "$SCRIPT_DIR/docker-auto-update.sh" --install-cron "${2:-5}"
    ;;
  auto-off)
    bash "$SCRIPT_DIR/docker-auto-update.sh" --uninstall-cron
    ;;
  auto-hook)
    bash "$SCRIPT_DIR/docker-auto-update.sh" --install-hook
    ;;
  auto-run)
    bash "$SCRIPT_DIR/docker-auto-update.sh"
    ;;
  auto-logs)
    tail -n 100 -f "$APP_DIR/data/auto-update.log"
    ;;
  *)
    echo "Usage: $0 {start|stop|restart|build|update|status|logs|health|auto-on [min]|auto-off|auto-hook|auto-run|auto-logs}"
    exit 1
    ;;
esac
