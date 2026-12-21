import { PrismaClient } from '@prisma/client';
import { Pool, type PoolConfig } from 'pg';

let prismaSingleton: PrismaClient | null = null;
let pgPoolSingleton: Pool | null = null;

let warnedPrismaAccelerate = false;

export function getPostgresUrl(): string | null {
  const raw = String(process.env.DATABASE_URL || '').trim();
  const direct = String(process.env.DIRECT_URL || '').trim();
  if (/^postgres(ql)?:\/\//i.test(raw)) return raw;
  if (/^postgres(ql)?:\/\//i.test(direct)) return direct;
  if (/^prisma(\+postgres)?:\/\//i.test(raw) && !warnedPrismaAccelerate) {
    warnedPrismaAccelerate = true;
    console.warn(
      '[postgres] DATABASE_URL uses prisma+postgres:// (Accelerate). Set DIRECT_URL (or DATABASE_URL) to your direct postgres://...@db.prisma.io:5432/postgres?sslmode=require URL from Prisma.io so pg.Pool and migrations can connect.'
    );
  }
  return null;
}

export function isPostgresConfigured(): boolean {
  return Boolean(getPostgresUrl());
}

export function getDatabaseEngineMode(): 'postgres' | 'sqlite' {
  const explicit = String(process.env.DB_ENGINE || '').trim().toLowerCase();
  if (explicit === 'sqlite') return 'sqlite';
  if (explicit === 'postgres' || explicit === 'postgresql') {
    return isPostgresConfigured() ? 'postgres' : 'sqlite';
  }
  return isPostgresConfigured() ? 'postgres' : 'sqlite';
}

function resolveSslConfig(connectionString: string): PoolConfig['ssl'] {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  const isLocal =
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('@postgres:');
  if (isLocal && !lower.includes('sslmode=require')) return false;
  return { rejectUnauthorized: false };
}

export function getPrismaClient(): PrismaClient {
  const url = getPostgresUrl();
  if (!url) {
    throw new Error('DATABASE_URL is not configured for PostgreSQL');
  }
  if (!prismaSingleton) {
    prismaSingleton = new PrismaClient({
      datasources: { db: { url } },
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return prismaSingleton;
}

export function getPgPool(): Pool {
  const url = getPostgresUrl();
  if (!url) {
    throw new Error('DATABASE_URL is not configured for PostgreSQL');
  }
  if (!pgPoolSingleton) {
    pgPoolSingleton = new Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX || 8),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      ssl: resolveSslConfig(url),
    });
    pgPoolSingleton.on('error', (err) => {
      console.error('[postgres] Unexpected pool client error:', err instanceof Error ? err.message : err);
    });
  }
  return pgPoolSingleton;
}

export async function pingPostgres(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  if (!isPostgresConfigured()) {
    return { ok: false, latencyMs: 0, error: 'DATABASE_URL not configured' };
  }
  const started = Date.now();
  try {
    const pool = getPgPool();
    await pool.query('SELECT 1');
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function closePostgresConnections(): Promise<void> {
  if (prismaSingleton) {
    try {
      await prismaSingleton.$disconnect();
    } catch {
      // ignore disconnect errors on shutdown
    }
    prismaSingleton = null;
  }
  if (pgPoolSingleton) {
    try {
      await pgPoolSingleton.end();
    } catch {
      // ignore pool shutdown errors
    }
    pgPoolSingleton = null;
  }
}
