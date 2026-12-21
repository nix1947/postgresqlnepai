# PostgreSQL & Prisma Production Architecture Guide

This platform operates a **dual-database architecture** so local development and scraper workflows run zero-config on **SQLite** while production deployments persist durably to **PostgreSQL** managed by **Prisma ORM** (`/prisma/schema.prisma`).

---

## 1. Dual-Database Architecture

```
Development / GitHub Actions Scrapers
  └─▶ SQLite (`data/nepse.sqlite`, migrations 001–004)
         │
         ▼ Centralized Validation (`dataQualityValidator.ts`)
         │   • Symbol, Fiscal Year, Quarter & ISO Date normalization
         │   • Finite numerical validation & Data Quality logs
         │   • Official > Third-Party Source Priority enforcement
         │
         ▼ Incremental Watermarked Sync (`postgresSyncService.ts`)
Production PostgreSQL (`DATABASE_URL` via Prisma ORM + `pg.Pool`)
  └─▶ Live Runtime Bridge (`postgresRuntimeBridge.ts` in `server.ts`)
         • Cold-boot hydration into ephemeral container runtime when needed
         • Periodic & event-driven non-blocking write-through sync
         • Graceful flush on SIGINT/SIGTERM
```

---

## 2. Consolidated Schema (`/prisma/schema.prisma` & SQLite Migration `004`)

In addition to retaining 100% of existing market, floorsheet, valuation, Phase 5, and trade-desk tables, migration `004` (`comprehensive_nepse_consolidation`) and `prisma/schema.prisma` consolidate:

1. **`company_profiles`** — Company overview, sector/industry, paid-up capital, listed shares, face value, promoter/public %, share registrar, contact/website, listing date.
2. **`financial_statement_lines`** — Normalized Balance Sheet, Profit & Loss, Cash Flow, and Key Ratio line items linked by symbol, FY, and quarter.
3. **`corporate_announcements`** — Company news, corporate announcements, events, regulatory filings, and attachment URLs.
4. **`dividend_history`** — Fiscal year-wise bonus %, cash %, total %, announcement, book-closure, distribution, and listing dates.
5. **`agm_history`** — AGM labels, fiscal year, meeting/book-closure dates, venue, agenda, resolutions, and notice URLs.
6. **`right_share_history`** — Ratios, units, issue price, opening/closing/book-closure/listing dates, approval/allotment details, and issue manager.
7. **`auction_history`** — Share type, auctioned/allotted units, cut-off price, dates, and issue manager.
8. **`annual_reports`** — Original company-official priority (`source_priority = 100`), document URL, publication year, MD&A, auditor report, corporate governance, business performance, risk disclosures, and future outlook.
9. **`macro_indicators`** — Official macroeconomic, monetary, fiscal, and regulatory metrics from Ministry of Finance (`mof.gov.np`), Nepal Rastra Bank (`nrb.org.np`), SEBON (`sebon.gov.np`), NEPSE (`nepalstock.com.np`), and CDSC (`is_official = 1`).
10. **`research_analytics`** — Third-party analytical summaries (e.g. `nepsealpha.com`) clearly separated with `is_official = 0` and source attribution.
11. **`data_quality_logs`**, **`db_sync_runs`**, **`db_sync_watermarks`** — Validation audit trail, sync job progress, watermarks, and resumable failure tracking.

---

## 3. Environment Variables

Configure via `.env` (local/server) or GitHub Actions Secrets (never commit real credentials):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (e.g. Prisma Postgres / hosted PostgreSQL). When unset, runtime uses local SQLite seamlessly. |
| `DIRECT_URL` | Optional direct PostgreSQL URL for `prisma migrate deploy` when using pooled `DATABASE_URL`. |
| `DB_ENGINE` | Optional explicit override: `postgres` or `sqlite`. |
| `PG_HYDRATE_ON_BOOT` | `true` (default) hydrates local SQLite from PostgreSQL on cold production startup. |
| `PG_POOL_MAX` | Connection pool size (default `8`). |
| `GEMINI_API_KEY` | Optional AI distillation & search grounding key. |

---

## 4. Prisma Setup, Migrations & Sync Commands

### First-Time PostgreSQL Provisioning
```bash
# 1. Generate Prisma Client
npm run prisma:generate

# 2. Apply Prisma migrations to target PostgreSQL database
DATABASE_URL="postgresql://..." npm run prisma:migrate:deploy

# 3. Initial full backfill from SQLite -> PostgreSQL with verification
DATABASE_URL="postgresql://..." npm run db:sync:postgres:full
```

### Ongoing Incremental Sync, Resume & Parity Check
```bash
# Incremental watermarked sync + row count/value verification
npm run db:sync:postgres

# Resume an interrupted or partially failed sync run
npm run db:sync:postgres:resume

# Parity check only (row counts + sample financial values)
npm run db:verify:postgres
```

### Rollback Procedure
- Prisma migrations live under `/prisma/migrations/`. To revert a failed schema rollout on PostgreSQL without losing data:
  1. Restore from automated point-in-time PostgreSQL snapshot, or mark/resolve migration status with `npx prisma migrate resolve --rolled-back <migration_name>`.
  2. Set `DB_ENGINE=sqlite` temporarily so production serves read/write traffic cleanly from the unified `data/nepse.sqlite.gz` bundle while PostgreSQL is restored.

---

## 5. Automated Data Collection Commands & GitHub Actions

Manual / CLI execution:
```bash
# Dynamic ShareSansar company profile, financial statements, news, dividends, AGMs, right shares, auctions
npm run collect:company -- --limit=40 --include-nepsealpha

# Official-first annual report discovery & section extraction
npm run collect:annual-reports -- --limit=25

# Official MoF, NRB, SEBON, NEPSE macro & third-party research collection
npm run collect:macro
```

GitHub Actions Workflows (`/.github/workflows/`):
- **`daily-nepse-postgres-sync.yml`**: Runs daily post-market + evening reconciliation: pulls comprehensive company, annual report, and macro data -> validates -> deploys Prisma schema -> syncs incrementally to PostgreSQL (with automatic `--resume` retry) -> verifies row counts & sample values -> archives step summaries and JSON logs.
- **`daily-nepse-eod-floorsheet.yml`**, **`daily-sharesansar.yml`**, **`nepal-regulatory-intelligence.yml`**, **`sync-sqlite-to-main.yml`**: Retain full existing `data-archive` + `nepse.sqlite.gz` workflows and conditionally sync updated tables to PostgreSQL whenever `secrets.DATABASE_URL` is configured.
