import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STORES, type Attribution, type Store } from '@/lib/queries/dashboard';
import type { VendorMode } from '@/lib/naver/vendor';
import type { ResolvedRange } from '@/lib/queries/range';
import type { SyncState } from '@/db/schema';

export function StoreFilter({
  store,
  range,
  attr,
  vendor = 'include',
  path = '/',
  extra = {},
  stores = STORES,
}: {
  store: Store;
  range: ResolvedRange;
  attr: Attribution;
  vendor?: VendorMode;
  path?: string;
  /** 그대로 유지할 추가 URL 파라미터(예: /ads 의 type, ctype) */
  extra?: Record<string, string>;
  /** 표시할 몰 목록(기본: 전체). /ads 는 쿠팡 광고가 없어 쿠팡을 뺀다. */
  stores?: Array<[Store, string]>;
}) {
  const xq = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  const base = `${range.key === 'custom' ? `from=${range.from}&to=${range.to}` : `range=${range.key}`}${attr === 'first' ? '&attr=first' : ''}`;
  // 벤더 제외는 스마트스토어가 포함된 보기에서만 의미가 있으므로 자사몰로 가면 떨어뜨림
  const vq = (key: Store) => (vendor === 'exclude' && (key === 'all' || key === 'smartstore') ? '&vendor=exclude' : '');
  return (
    <div className="inline-flex rounded-lg border bg-background p-0.5" aria-label="몰 선택">
      {stores.map(([key, label]) => (
        <Link
          key={key}
          href={`${path}?${base}${key === 'all' ? '' : `&store=${key}`}${vq(key)}${xq}`}
          aria-current={store === key ? 'true' : undefined}
          className={cn(
            'rounded-md px-3 py-1 text-sm transition-colors',
            store === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

const hhmm = (d: Date) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/** "스마트스토어 동기화: 10.22. 20:32"; a warning icon with the error as tooltip when the last run failed. */
export function SyncStatus({ state, label = '스마트스토어' }: { state: SyncState | null; label?: string }) {
  const at = state?.lastSuccessAt;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums" title={state?.lastError ?? undefined}>
      {state?.lastError ? <AlertTriangle className="size-3.5 text-amber-500" aria-label="동기화 실패" /> : null}
      {label} 동기화: {at ? hhmm(at) : '아직 없음'}
    </span>
  );
}

/** Marks cards that only cover Cafe24 when another store is selected. */
export function Cafe24Only({ store }: { store: Store }) {
  if (store === 'cafe24') return null;
  return <span className="ml-1.5 text-xs font-normal text-muted-foreground">자사몰 기준</span>;
}

/** 스마트스토어 매출의 벤더 포함/제외 토글. 자사몰 보기에서는 의미가 없어 숨긴다. 다른 파라미터는 유지. */
export function VendorFilter({
  vendor,
  store,
  range,
  attr,
  path = '/',
}: {
  vendor: VendorMode;
  store: Store;
  range: ResolvedRange;
  attr: Attribution;
  path?: string;
}) {
  if (store === 'cafe24' || store === 'coupang') return null;
  const base = `${range.key === 'custom' ? `from=${range.from}&to=${range.to}` : `range=${range.key}`}${attr === 'first' ? '&attr=first' : ''}${store === 'all' ? '' : `&store=${store}`}`;
  return (
    <div className="inline-flex rounded-lg border bg-background p-0.5" aria-label="벤더 포함 여부" title="벤더: 협업상품([업체x브랜드])·쇼핑커넥트 유입 주문">
      {(
        [
          ['include', '벤더 포함'],
          ['exclude', '벤더 제외'],
        ] as const
      ).map(([key, label]) => (
        <Link
          key={key}
          href={`${path}?${base}${key === 'exclude' ? '&vendor=exclude' : ''}`}
          aria-current={vendor === key ? 'true' : undefined}
          className={cn(
            'rounded-md px-3 py-1 text-sm transition-colors',
            vendor === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
