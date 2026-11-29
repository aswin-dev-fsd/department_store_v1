// Executable for seed-volume.ts: npm run db:seed-volume -- [--url-from TEST_DATABASE_URL]
// Migrates the target database, then fills it. Plain ASCII output, for any Windows terminal.
import { parseArgs } from 'node:util';
import { createDb, describeConnection, runMigrations } from '@ds/database';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { fail, out } from './cli.js';
import { seedVolume, VOLUME_PASSWORD } from './seed-volume.js';

// Only these may name the target, so a URL (and its password) never appears on a command line
const URL_VARIABLES = ['DATABASE_URL', 'TEST_DATABASE_URL'] as const;

/** Run the seed and return the process exit code: 0 done, 1 refused or failed, 2 bad arguments. */
async function main(): Promise<number> {
  let urlFrom: string;
  try {
    const { values } = parseArgs({
      options: { 'url-from': { type: 'string', default: 'DATABASE_URL' } },
    });
    urlFrom = values['url-from'];
  } catch (error) {
    fail(`ERROR: ${error instanceof Error ? error.message : error}`);
    return 2;
  }
  if (!(URL_VARIABLES as readonly string[]).includes(urlFrom)) {
    fail(`ERROR: --url-from must be one of ${URL_VARIABLES.join(', ')}`);
    return 2;
  }
  const url = urlFrom === 'TEST_DATABASE_URL' ? env.TEST_DATABASE_URL : env.DATABASE_URL;
  if (!url) {
    fail(`ERROR: ${urlFrom} is not set`);
    return 2;
  }

  // Say where it is about to write, so running it against the wrong database is obvious
  out(`Database: ${describeConnection(url)} (from ${urlFrom})`);
  const { db, pool } = createDb(url);
  try {
    const applied = await runMigrations(url);
    out(applied ? `Migrations applied: ${applied}` : 'Migrations: already up to date');
    out('Seeding (one transaction; a few minutes for the full volume)...');
    const started = Date.now();
    const result = await seedVolume(db, { nodeEnv: env.NODE_ENV });
    out();
    out(`OK in ${Math.round((Date.now() - started) / 1000)} s: branch VOL (id ${result.branchId})`);
    out(`  ${result.items} items, ${result.customers} customers`);
    out(`  ${result.bills} bills from ${result.firstDate} to ${result.lastDate}`);
    out(`  ${result.billLines} bill lines, ${result.movements} stock movements`);
    out();
    out(
      `  Logins (throwaway data only): vadmin, vcash1, vcash2, vcash3 - password ${VOLUME_PASSWORD}`,
    );
    out();
    return 0;
  } catch (error) {
    fail(
      error instanceof AppError
        ? `ERROR: ${error.message}`
        : `ERROR: seed failed: ${error instanceof Error ? error.message : error}`,
    );
    return 1;
  } finally {
    await pool.end();
  }
}

process.exitCode = await main();
