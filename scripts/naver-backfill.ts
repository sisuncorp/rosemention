import { getDb, runMigrations } from '../src/db/client';
import { createNaverClient, naverCredentials } from '../src/lib/naver/client';
import { backfillSmartstore } from '../src/lib/naver/sync';
import { isDateStr, todayKst } from '../src/lib/queries/range';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const from = arg('from');
  const to = arg('to') ?? todayKst();
  if (!isDateStr(from) || !isDateStr(to)) {
    console.error('usage: npm run naver:backfill -- --from YYYY-MM-DD [--to YYYY-MM-DD]');
    process.exit(1);
  }
  const creds = naverCredentials();
  if (!creds) {
    console.error('NAVER_ID / NAVER_SECRET are not set');
    process.exit(1);
  }
  await runMigrations();
  const total = await backfillSmartstore(getDb(), createNaverClient(creds), from, to, (day, n) => console.log(`${day}: ${n}`));
  console.log(`done: ${total} product orders`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
