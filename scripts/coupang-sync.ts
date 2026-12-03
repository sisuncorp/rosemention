// 쿠팡 증분 동기화: 마지막 동기화일 7일 전부터 오늘(KST)까지 하루 단위로 전체 주문을 다시 가져온다.
// 쿠팡 Wing OPEN API 허용 IP에 등록된 PC에서만 실행한다(Vercel 불가): npm run coupang:sync
import { getDb, runMigrations } from '../src/db/client';
import { coupangCredentials, isCoupangIpError } from '../src/lib/coupang/client';
import { getCoupangSyncState, syncCoupang } from '../src/lib/coupang/sync';

const IP_HINT =
  '→ 이 PC의 IP가 쿠팡 Wing OPEN API 키의 허용 IP에 없습니다. https://api.ipify.org 에서 IP를 확인해 추가하세요 (기존 IP는 지우지 마세요).';

async function main() {
  if (!coupangCredentials()) {
    console.error('COUPANG_API_KEY / COUPANG_SECRET_KEY / COUPANG_VENDOR_ID 가 설정되지 않았습니다 (.env.production.local 확인)');
    process.exit(1);
  }
  await runMigrations();
  const db = getDb();
  const before = await getCoupangSyncState(db);
  console.log(`마지막 동기화일: ${before?.cursor?.toISOString() ?? '없음 (최근 7일부터)'}`);
  console.log('가져오는 중...');
  const result = await syncCoupang(db, { onDay: (day, n) => console.log(`${day}: ${n}건`) });
  if (result.status === 'ok') {
    console.log(`완료: ${result.days}일, 주문 상품 ${result.items}건 반영, 동기화일 ${result.cursor}`);
    process.exit(0);
  }
  if (result.status === 'skipped') {
    console.error(`건너뜀: ${result.reason === 'locked' ? '다른 동기화가 실행 중입니다. 몇 분 뒤 다시 실행하세요.' : result.reason}`);
    process.exit(1);
  }
  console.error(`실패: ${result.error}`);
  if (isCoupangIpError(result.error)) console.error(IP_HINT);
  process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
