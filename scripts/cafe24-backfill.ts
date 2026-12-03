import { getDb, runMigrations } from '../src/db/client';
import { accessToken, cafe24Config, createCafe24Client } from '../src/lib/cafe24/client';
import { backfillCafe24, CAFE24_SYNC_KEY } from '../src/lib/cafe24/sync';
import { isDateStr, todayKst } from '../src/lib/queries/range';
import { acquireSyncLock, updateSyncState } from '../src/lib/sync/state';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const from = arg('from');
  const to = arg('to') ?? todayKst();
  if (!isDateStr(from) || !isDateStr(to)) {
    console.error('usage: npm run cafe24:backfill -- --from YYYY-MM-DD [--to YYYY-MM-DD]');
    process.exit(1);
  }
  const cfg = cafe24Config();
  if (!cfg) {
    console.error('CAFE24_CLIENT / CAFE24_SECRET / CAFE24_MALL_ID are not set');
    process.exit(1);
  }
  await runMigrations();
  const db = getDb();
  // Hold the sync lock: the token refresh rotates the refresh token.
  if (!(await acquireSyncLock(db, CAFE24_SYNC_KEY, new Date()))) {
    console.error('cafe24 sync is running; try again in a few minutes');
    process.exit(1);
  }
  try {
    const client = createCafe24Client(cfg, await accessToken(db, cfg));
    const total = await backfillCafe24(db, client, from, to, (a, b, n) => console.log(`${a}~${b}: ${n}`));
    console.log(`done: ${total} orders`);
  } finally {
    await updateSyncState(db, CAFE24_SYNC_KEY, { lockedUntil: null });
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
