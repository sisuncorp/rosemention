// 지정한 기간(KST)의 쿠팡 주문을 하루 단위로 다시 가져온다: npm run coupang:backfill -- --from YYYY-MM-DD --to YYYY-MM-DD
import { getDb, runMigrations } from '../src/db/client';
import { coupangCredentials, createCoupangClient, isCoupangIpError } from '../src/lib/coupang/client';
import { backfillCoupang } from '../src/lib/coupang/sync';
import { isDateStr, todayKst } from '../src/lib/queries/range';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const from = arg('from');
  const to = arg('to') ?? todayKst();
  if (!isDateStr(from) || !isDateStr(to) || from > to) {
    console.error('사용법: npm run coupang:backfill -- --from YYYY-MM-DD --to YYYY-MM-DD');
    process.exit(1);
  }
  const creds = coupangCredentials();
  if (!creds) {
    console.error('COUPANG_API_KEY / COUPANG_SECRET_KEY / COUPANG_VENDOR_ID 가 설정되지 않았습니다 (.env.production.local 확인)');
    process.exit(1);
  }
  await runMigrations();
  try {
    const total = await backfillCoupang(getDb(), createCoupangClient(creds), from, to, (day, n) => console.log(`${day}: ${n}건`));
    console.log(`완료: 주문 상품 ${total}건`);
    process.exit(0);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`실패: ${msg}`);
    if (isCoupangIpError(msg)) {
      console.error('→ 이 PC의 IP가 쿠팡 Wing OPEN API 키의 허용 IP에 없습니다. https://api.ipify.org 에서 IP를 확인해 추가하세요 (기존 IP는 지우지 마세요).');
    }
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
