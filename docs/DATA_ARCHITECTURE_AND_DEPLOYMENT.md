# Data Architecture, Source Priority & Production Deployment

## 1. Source Priority & Official vs. Third-Party Separation

All ingestion pipelines assign an explicit `source_website`, `source_priority`, `collected_at`, and `validation_status` before writing to SQLite or syncing to PostgreSQL:

| Priority | Source Class | Examples | Usage |
| --- | --- | --- | --- |
| `100` | Official Company Publications | Company websites, Annual Report PDFs | Authoritative annual financials, MD&A, auditor reports, governance |
| `90` | Government & Regulators | NEPSE (`nepalstock.com.np`), NRB (`nrb.org.np`), SEBON (`sebon.gov.np`), MoF (`mof.gov.np`) | Daily OHLC, floorsheet, monetary/fiscal macro indicators, circulars |
| `80` | Market Infrastructure & Ratings | CDSC, NIA, ICRA Nepal, CARE Ratings Nepal | Settlement notices, lock-in, credit ratings |
| `50` | Primary Market Aggregator | ShareSansar (`sharesansar.com/company/<symbol>`) | Dynamic company profiles, financial statement tables, corporate actions, dividends, AGMs, right shares, auctions |
| `30` | Third-Party Research | NepseAlpha (`nepsealpha.com`) | Analytical summaries & peer comparisons stored separately in `research_analytics` (`is_official = 0`) |

**Null & Conflict Guardrails**:
- Null or empty incoming values never overwrite existing valid fields in either SQLite (`COALESCE`) or PostgreSQL batch UPSERTs.
- Lower-priority sources never overwrite verified higher-priority figures for the same record.

---

## 2. Production API Endpoints Added

- `GET /healthz`: Reports runtime health plus `dbEngine` (`postgres` or `sqlite`) and `postgresConfigured`.
- `GET /api/db/sync-status`: Returns PostgreSQL bridge connectivity, last sync runs (`db_sync_runs`), per-table watermarks (`db_sync_watermarks`), and recent validation logs (`data_quality_logs`).
- `POST /api/db/sync`: Triggers an on-demand `incremental`, `full`, or `resume` SQLite -> PostgreSQL sync with parity verification.
- `GET /api/company/:symbol/comprehensive`: Returns consolidated profile, normalized statement lines, announcements, dividends, AGMs, right shares, auctions, annual reports, and analytical insights for any NEPSE symbol.
- `POST /api/annual-reports/:symbol/collect`: Triggers official-first annual report crawl/indexing for a symbol.
- `GET /api/macro/indicators` & `POST /api/macro/refresh`: Serves and refreshes official macroeconomic indicators (`is_official = 1`) separately from third-party research analytics (`is_official = 0`).

---

## 3. Production Deployment Steps (Render / Docker / Node 22)

1. Set environment variables (`NODE_ENV=production`, `DATABASE_URL=...`, optional `GEMINI_API_KEY=...`).
2. Build command:
   ```bash
   npm install && npm run build
   ```
   (`npm run build` runs `prisma generate && vite build && node scripts/prepare-bundle-db.mjs` cleanly even if `DATABASE_URL` is absent at build time.)
3. Apply database schema migrations against production PostgreSQL:
   ```bash
   npm run prisma:migrate:deploy
   ```
4. Start server:
   ```bash
   npm start
   ```
   On boot, `server.ts` connects to PostgreSQL, hydrates local runtime SQLite if needed (`PG_HYDRATE_ON_BOOT=true`), serves traffic from fast in-memory/SQLite read caches, and periodically flushes live mutations back to PostgreSQL.
5. Add `DATABASE_URL` (and optionally `DIRECT_URL`, `GEMINI_API_KEY`) to GitHub Repository Secrets so all scheduled GitHub Actions workflows automatically synchronize newly scraped data into PostgreSQL.
