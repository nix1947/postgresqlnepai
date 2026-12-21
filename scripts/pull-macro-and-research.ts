import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { resolveDataDirForProjectRoot } from '../server/db/sqliteAdapter.ts';
import { collectMacroAndRegulatoryIndicators } from '../server/macro/macroCollectorService.ts';

function parseArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

async function main() {
  const dataDir = parseArg('data-dir') || resolveDataDirForProjectRoot(process.cwd());
  const db = getAppDb(dataDir);
  const outcome = await collectMacroAndRegulatoryIndicators({ dataDir });
  db.checkpointWal();
  console.log(JSON.stringify({ dataDir, ...outcome }, null, 2));
}

main()
  .catch((err) => {
    console.error('[pull-macro-and-research] Fatal error:', err);
    process.exit(1);
  })
  .finally(() => {
    closeAllAppDbs();
  });
