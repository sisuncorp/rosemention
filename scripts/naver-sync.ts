// 스마트스토어 증분 동기화: 마지막 동기화 지점(cursor)부터 지금까지의 주문 변경을 가져온다.
// 네이버 커머스API센터에 IP가 등록된 PC에서 실행한다: npm run naver:sync
import { getDb, runMigrations } from '../src/db/client';
import { naverCredentials } from '../src/lib/naver/client';
import { getSmartstoreSyncState, syncSmartstore } from '../src/lib/naver/sync';

async function main() {
  if (!naverCredentials()) {
    console.error('NAVER_ID / NAVER_SECRET 이 설정되지 않았습니다 (.env.production.local 확인)');
    process.exit(1);
  }
  await runMigrations();
  const db = getDb();
  const before = await getSmartstoreSyncState(db);
  console.log(`마지막 동기화 지점: ${before?.cursor?.toISOString() ?? '없음 (최근 24시간부터)'}`);
  console.log('가져오는 중...');
  const result = await syncSmartstore(db);
  if (result.status === 'ok') {
    console.log(`완료: 상품주문 ${result.upserted}건 반영, 동기화 지점 ${result.cursor.toISOString()}`);
    process.exit(0);
  }
  if (result.status === 'skipped') {
    console.error(`건너뜀: ${result.reason === 'locked' ? '다른 동기화가 실행 중입니다. 몇 분 뒤 다시 실행하세요.' : result.reason}`);
    process.exit(1);
  }
  console.error(`실패: ${result.error}`);
  if (result.error.includes('IP_NOT_ALLOWED')) {
    console.error('→ 이 PC의 IP가 커머스API센터에 등록되지 않았습니다. https://api.ipify.org 에서 IP를 확인해 등록하세요.');
  }
  process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
