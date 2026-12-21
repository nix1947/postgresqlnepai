import { isPostgresConfigured } from './postgresClient.ts';

function isTruthy(val: string | undefined): boolean {
  const normalized = String(val || '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

/**
 * Returns true when jobs and server stores should persist strictly into the database
 * and skip writing redundant flat CSV/JSON/gzip mirror files to disk.
 *
 * Activated automatically whenever PostgreSQL (DATABASE_URL/DIRECT_URL) is configured
 * unless WRITE_FLAT_FILES=true is explicitly set, or whenever DB_ONLY_MODE=true.
 */
export function isDbOnlyMode(): boolean {
  if (isTruthy(process.env.WRITE_FLAT_FILES)) return false;
  if (isTruthy(process.env.DB_ONLY_MODE) || isTruthy(process.env.SKIP_FLAT_FILES)) return true;
  return isPostgresConfigured();
}

/**
 * Raw uncompressed official floor sheet payloads average ~14 MB/day and duplicate
 * normalized rows stored in `floorsheet_contracts`. Default OFF to prevent runaway disk growth.
 */
export function shouldSaveFloorsheetRaw(): boolean {
  return isTruthy(process.env.SAVE_FLOORSHEET_RAW);
}
