# NEPSE Workbench — Local/Self-Hosted Docker Image (Node 22 + Express + Vite + Prisma Postgres)
FROM node:22-bookworm-slim AS base

RUN apt-get update -y && \
    apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      git \
      gzip \
      openssl \
      postgresql-client \
      python3 \
      python3-venv \
      sqlite3 && \
    rm -rf /var/lib/apt/lists/*

ENV VIRTUAL_ENV=/opt/venv
ENV PATH="$VIRTUAL_ENV/bin:$PATH"

COPY scripts/requirements-regulatory.txt scripts/requirements-valuation.txt /tmp/py-reqs/
RUN python3 -m venv "$VIRTUAL_ENV" && \
    pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r /tmp/py-reqs/requirements-regulatory.txt -r /tmp/py-reqs/requirements-valuation.txt && \
    rm -rf /tmp/py-reqs

WORKDIR /app

# Install dependencies first for Docker layer caching
COPY package.json package-lock.json* ./
COPY prisma ./prisma
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi

# Copy app source and build frontend + generate Prisma client
COPY . .
RUN chmod +x scripts/docker-entrypoint.sh scripts/docker-git-data-sync.sh && \
    npx prisma generate && \
    npm run build && \
    mkdir -p /app/data /app/seed && \
    if [ -f /app/data/nepse.sqlite.gz ]; then cp /app/data/nepse.sqlite.gz /app/seed/nepse.sqlite.gz; fi && \
    if [ -f /app/data/nepse.sqlite.gz.sha256 ]; then cp /app/data/nepse.sqlite.gz.sha256 /app/seed/nepse.sqlite.gz.sha256; fi

ENV NODE_ENV=production
ENV PORT=3000
ENV DISABLE_HMR=true

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/healthz || exit 1

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
