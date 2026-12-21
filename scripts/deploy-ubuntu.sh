#!/usr/bin/env bash
# Single-script Ubuntu deployment for NEPSE Workbench (Node 22 + Express + Vite + Prisma Postgres)
#
# Usage (inside your cloned repo on Ubuntu 22.04/24.04):
#   bash scripts/deploy-ubuntu.sh
#
# Optional environment variables:
#   APP_DIR=/opt/nepse-workbench   Target directory if cloning
#   REPO_URL=https://...           Git repo URL (only needed if not running inside repo)
#   BRANCH=main                    Git branch to pull
#   PORT=3000                      App port (default 3000)
#   DOMAIN=nepse.example.com       Optional: auto-configure Nginx reverse proxy
#   ENABLE_SSL=1                   Optional: run certbot for HTTPS (requires DOMAIN + DNS pointed here)
#   LOCAL_POSTGRES=1               Optional: install & configure local PostgreSQL on this Ubuntu server
#   PG_DB=nepse_db                 Optional: local database name (used with LOCAL_POSTGRES=1)
#   PG_USER=nepse_user             Optional: local database user (used with LOCAL_POSTGRES=1)
#   ALLOW_SQLITE=1                 Optional: allow starting without DATABASE_URL (local SQLite mode)
#
# Note: Never commit .env or database passwords to git. Put DATABASE_URL / DIRECT_URL in .env.

set -euo pipefail

APP_NAME="${APP_NAME:-nepse-workbench}"
PORT="${PORT:-3000}"
BRANCH="${BRANCH:-main}"
DOMAIN="${DOMAIN:-}"
ENABLE_SSL="${ENABLE_SSL:-0}"
LOCAL_POSTGRES="${LOCAL_POSTGRES:-0}"
PG_DB="${PG_DB:-nepse_db}"
PG_USER="${PG_USER:-nepse_user}"
ALLOW_SQLITE="${ALLOW_SQLITE:-0}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ -f "$DEFAULT_DIR/package.json" ]]; then
  APP_DIR="${APP_DIR:-$DEFAULT_DIR}"
else
  APP_DIR="${APP_DIR:-/opt/$APP_NAME}"
fi

SUDO=""
if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  SUDO="sudo"
fi

echo "==> [1/7] Installing Ubuntu system prerequisites..."
$SUDO apt-get update -y
$SUDO apt-get install -y ca-certificates curl git build-essential sqlite3

echo "==> [2/7] Checking Node.js 22+..."
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_VER="$(node -v | sed 's/^v//')"
  NODE_MAJOR="${NODE_VER%%.*}"
  NODE_MINOR="$(echo "$NODE_VER" | cut -d. -f2)"
  if [[ "$NODE_MAJOR" -gt 22 || ( "$NODE_MAJOR" -eq 22 && "$NODE_MINOR" -ge 18 ) ]]; then
    NEED_NODE=0
    echo "    Found Node.js v$NODE_VER (OK)"
  else
    echo "    Found Node.js v$NODE_VER (need >= 22.18.0), upgrading..."
  fi
fi

if [[ "$NEED_NODE" -eq 1 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
  echo "    Installed Node.js $(node -v)"
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "    Installing PM2 process manager..."
  $SUDO npm install -g pm2
fi

echo "==> [3/7] Preparing application code in $APP_DIR..."
if [[ ! -d "$APP_DIR/.git" && -n "${REPO_URL:-}" ]]; then
  $SUDO mkdir -p "$(dirname "$APP_DIR")"
  $SUDO git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  $SUDO chown -R "$(id -u):$(id -g)" "$APP_DIR"
elif [[ -d "$APP_DIR/.git" ]]; then
  git -C "$APP_DIR" fetch --all --prune
  git -C "$APP_DIR" pull --ff-only origin "$BRANCH" || true
fi

cd "$APP_DIR"
mkdir -p data

echo "==> [4/7] Checking .env & database configuration..."
if [[ "$LOCAL_POSTGRES" -eq 1 ]]; then
  echo "    Provisioning optional local PostgreSQL ($PG_DB / $PG_USER)..."
  $SUDO apt-get install -y postgresql postgresql-contrib openssl
  $SUDO systemctl enable --now postgresql

  EXISTING_DB_URL=""
  if [[ -f .env ]]; then
    EXISTING_DB_URL="$(grep -E '^DATABASE_URL=' .env | head -n1 | cut -d= -f2- || true)"
  fi

  if [[ -n "$EXISTING_DB_URL" ]]; then
    echo "    Found existing DATABASE_URL in .env — keeping it (idempotent)."
  else
    PG_PASS="$(openssl rand -hex 20)"
    # Escape single quotes in identifiers just in case
    $SUDO -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${PG_USER}') THEN
    CREATE ROLE "${PG_USER}" LOGIN PASSWORD '${PG_PASS}';
  ELSE
    ALTER ROLE "${PG_USER}" WITH LOGIN PASSWORD '${PG_PASS}';
  END IF;
END
\$\$;
SQL
    if ! $SUDO -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${PG_DB}'" | grep -q 1; then
      $SUDO -u postgres createdb -O "$PG_USER" "$PG_DB"
    fi
    $SUDO -u postgres psql -v ON_ERROR_STOP=1 -d "$PG_DB" -c "GRANT ALL ON SCHEMA public TO \"${PG_USER}\";" >/dev/null

    LOCAL_PG_URL="postgresql://${PG_USER}:${PG_PASS}@127.0.0.1:5432/${PG_DB}?schema=public"
    if [[ ! -f .env ]]; then
      cat > .env <<EOF
NODE_ENV=production
PORT=$PORT
DISABLE_HMR=true
DB_ENGINE=postgres
DATABASE_URL=$LOCAL_PG_URL
DIRECT_URL=$LOCAL_PG_URL
PG_AUTO_MIGRATE_ON_BOOT=true
PG_AUTO_SEED_FROM_SQLITE=true
GEMINI_API_KEY=
EOF
    else
      sed -i '/^DB_ENGINE=/d;/^DATABASE_URL=/d;/^DIRECT_URL=/d' .env
      cat >> .env <<EOF
DB_ENGINE=postgres
DATABASE_URL=$LOCAL_PG_URL
DIRECT_URL=$LOCAL_PG_URL
EOF
    fi
    chmod 600 .env
    echo "    Local PostgreSQL ready — credentials saved securely in .env (chmod 600)."
  fi
fi

if [[ ! -f .env ]]; then
  cat > .env <<EOF
NODE_ENV=production
PORT=$PORT
DISABLE_HMR=true
DB_ENGINE=postgres
DATABASE_URL=
DIRECT_URL=
PG_AUTO_MIGRATE_ON_BOOT=true
PG_AUTO_SEED_FROM_SQLITE=true
GEMINI_API_KEY=
EOF
  chmod 600 .env
  echo ""
  echo "Created $APP_DIR/.env"
  if [[ "$ALLOW_SQLITE" -ne 1 ]]; then
    echo "STOPPED: Choose a database mode and re-run:"
    echo "  1) External Prisma.io / Postgres: add DATABASE_URL & DIRECT_URL to $APP_DIR/.env, then run:"
    echo "       bash scripts/deploy-ubuntu.sh"
    echo "  2) Local PostgreSQL on this server:"
    echo "       LOCAL_POSTGRES=1 bash scripts/deploy-ubuntu.sh"
    echo "  3) Local SQLite only:"
    echo "       ALLOW_SQLITE=1 bash scripts/deploy-ubuntu.sh"
    exit 1
  fi
fi

# Read env vars safely without printing values
set -a
# shellcheck disable=SC1091
source .env
set +a

echo "==> [5/7] Installing dependencies, running Prisma migrations, and building..."
if [[ -f package-lock.json ]]; then
  npm ci --legacy-peer-deps
else
  npm install --legacy-peer-deps
fi

npx prisma generate

if [[ -n "${DIRECT_URL:-}" || -n "${DATABASE_URL:-}" ]]; then
  echo "    Applying Prisma database migrations..."
  if [[ -n "${DIRECT_URL:-}" ]]; then
    DATABASE_URL="$DIRECT_URL" npx prisma migrate deploy
  else
    npx prisma migrate deploy
  fi
else
  echo "    No DATABASE_URL/DIRECT_URL set — skipping Prisma migrate (SQLite fallback mode)."
fi

npm run build

echo "==> [6/7] Starting/reloading app with PM2..."
if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  PORT="$PORT" NODE_ENV=production pm2 restart "$APP_NAME" --update-env
else
  PORT="$PORT" NODE_ENV=production pm2 start npm --name "$APP_NAME" --cwd "$APP_DIR" -- start
fi

pm2 save
if command -v systemctl >/dev/null 2>&1; then
  pm2 startup systemd -u "$(whoami)" --hp "$HOME" >/dev/null 2>&1 || true
fi

if [[ -n "$DOMAIN" ]]; then
  echo "    Configuring Nginx reverse proxy for $DOMAIN..."
  $SUDO apt-get install -y nginx
  $SUDO tee "/etc/nginx/sites-available/$APP_NAME" >/dev/null <<EOF
server {
    listen 80;
    server_name $DOMAIN;

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
}
EOF
  $SUDO ln -sf "/etc/nginx/sites-available/$APP_NAME" "/etc/nginx/sites-enabled/$APP_NAME"
  $SUDO rm -f /etc/nginx/sites-enabled/default
  $SUDO nginx -t
  $SUDO systemctl reload nginx

  if [[ "$ENABLE_SSL" -eq 1 ]]; then
    echo "    Setting up HTTPS with Certbot..."
    $SUDO apt-get install -y certbot python3-certbot-nginx
    $SUDO certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email
  fi
fi

echo "==> [7/7] Verifying health check..."
sleep 3
if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null; then
  echo ""
  echo "SUCCESS! $APP_NAME is running on port $PORT."
  PROTO="http"
  [[ "$ENABLE_SSL" -eq 1 ]] && PROTO="https"
  [[ -n "$DOMAIN" ]] && echo "Domain: $PROTO://$DOMAIN"
  echo "Useful commands:"
  echo "  pm2 status"
  echo "  pm2 logs $APP_NAME"
  echo "  bash scripts/deploy-ubuntu.sh   # pull updates & redeploy"
else
  echo "WARNING: Health check did not respond yet. Check logs with: pm2 logs $APP_NAME"
  exit 1
fi
