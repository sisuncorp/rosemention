import { buttonVariants } from '@/components/ui/button';
import { formatKst } from '@/lib/format';
import type { Cafe24Token, SyncState } from '@/db/schema';

const RESULT: Record<string, string> = {
  connected: '카페24 연결이 완료됐습니다.',
  not_configured: 'CAFE24_CLIENT / CAFE24_SECRET / CAFE24_MALL_ID 환경변수가 없습니다.',
  invalid_state: '인증 요청이 만료됐거나 올바르지 않습니다. 다시 시도해 주세요.',
  exchange_failed: '토큰 발급에 실패했습니다. Redirect URI와 앱 권한(mall.read_order)을 확인해 주세요.',
};

export function Cafe24Connect({
  mallId,
  redirectUri,
  token,
  sync,
  result,
}: {
  mallId: string | null;
  redirectUri: string;
  token: Cafe24Token | null;
  sync: SyncState | null;
  result?: string;
}) {
  const expired = token?.refreshExpiresAt ? token.refreshExpiresAt.getTime() < Date.now() : false;
  const connected = !!token && !expired;
  return (
    <div className="space-y-3 text-sm">
      {result ? (
        <p className={result === 'connected' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
          {RESULT[result] ?? `연결 실패: ${result}`}
        </p>
      ) : null}
      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
        <dt className="text-muted-foreground">몰 ID</dt>
        <dd className="font-mono">{mallId ?? '설정 안 됨'}</dd>
        <dt className="text-muted-foreground">상태</dt>
        <dd>{connected ? '연결됨' : expired ? '만료됨 (재연결 필요)' : '연결 안 됨'}</dd>
        <dt className="text-muted-foreground">마지막 동기화</dt>
        <dd className="tabular-nums">
          {sync?.lastSuccessAt ? formatKst(sync.lastSuccessAt) : '-'}
          {sync?.lastError ? <span className="ml-2 text-rose-600 dark:text-rose-400">오류: {sync.lastError}</span> : null}
        </dd>
        <dt className="text-muted-foreground">Redirect URI</dt>
        <dd className="break-all font-mono text-xs">{redirectUri}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        카페24 개발자센터의 앱 설정에 위 Redirect URI를 등록한 뒤 연결하세요. 카카오페이·네이버페이 주문 중 수집 스크립트가 놓친 주문을 자사몰 매출에 보충하는 데 씁니다.
      </p>
      {mallId ? (
        <a href="/api/cafe24/connect" className={buttonVariants({ variant: connected ? 'outline' : 'default', size: 'sm' })}>
          {connected ? '다시 연결' : '카페24 연결'}
        </a>
      ) : null}
    </div>
  );
}
