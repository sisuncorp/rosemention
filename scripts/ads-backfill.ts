import { getDb, runMigrations } from '../src/db/client';
import { createSearchAdClient, searchAdCredentials } from '../src/lib/ads/client';
import { backfillAds, CONVERSION_RETENTION_DAYS } from '../src/lib/ads/sync';
import { addDays, isDateStr, todayKst } from '../src/lib/queries/range';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const from = arg('from');
  const to = arg('to') ?? todayKst();
  if (!isDateStr(from) || !isDateStr(to)) {
    console.error('usage: npm run ads:backfill -- --from YYYY-MM-DD [--to YYYY-MM-DD]');
    process.exit(1);
  }
  const creds = searchAdCredentials();
  if (!creds) {
    console.error('NAVER_API_KEY / NAVER_SECRET_KEY / NAVER_CUSTOMER_ID are not set');
    process.exit(1);
  }
  const earliest = addDays(todayKst(), -CONVERSION_RETENTION_DAYS);
  if (from < earliest) console.log(`note: 구매완료 전환 보고서는 45일만 보관되어 ${earliest} 이전은 건너뜁니다 (노출·클릭 등 통계는 ${from}부터 채웁니다).`);
  await runMigrations();
  const total = await backfillAds(getDb(), createSearchAdClient(creds), from, to, (d, n) => console.log(`${d}: ${n}`), {
    onConversion: (d, r) => console.log(`${d} conversions: ${r}`),
  });
  console.log(`done: ${total} rows`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
