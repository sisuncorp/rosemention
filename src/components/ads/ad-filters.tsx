import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { Store } from '@/lib/queries/dashboard';
import { AD_TYPES, ctypeOptions, type AdAvailability, type AdTypeFilter } from '@/lib/queries/ad-performance';
import type { ResolvedRange } from '@/lib/queries/range';

const base = (range: ResolvedRange, store: Store) => `${range.key === 'custom' ? `from=${range.from}&to=${range.to}` : `range=${range.key}`}${store === 'all' ? '' : `&store=${store}`}`;

const on = 'bg-primary text-primary-foreground';
const off = 'text-muted-foreground hover:text-foreground';
const disabled = 'cursor-not-allowed text-muted-foreground/40';

/** 광고 종류(전체 / 검색광고 / 성과형광고). 데이터가 없는 종류는 비활성(회색). */
export function AdTypeFilter({ type, store, range, availability }: { type: AdTypeFilter; store: Store; range: ResolvedRange; availability: AdAvailability }) {
  return (
    <div className="inline-flex rounded-lg border bg-background p-0.5" aria-label="광고 종류">
      {AD_TYPES.map(([key, label]) => {
        const empty = key !== 'all' && !availability.kinds[key] && type !== key;
        const cls = cn('rounded-md px-3 py-1 text-sm transition-colors', type === key ? on : empty ? disabled : off);
        return empty ? (
          <span key={key} aria-disabled="true" title="이 기간에 데이터가 없습니다" className={cls}>
            {label}
          </span>
        ) : (
          <Link key={key} href={`/ads?${base(range, store)}${key === 'all' ? '' : `&type=${key}`}`} aria-current={type === key ? 'true' : undefined} className={cls}>
            {label}
          </Link>
        );
      })}
    </div>
  );
}

/** 캠페인 유형. 광고 종류가 검색광고/성과형광고일 때만 표시. */
export function AdCtypeFilter({ type, ctype, store, range, availability }: { type: AdTypeFilter; ctype: string; store: Store; range: ResolvedRange; availability: AdAvailability }) {
  if (type === 'all') return null;
  const options: Array<[string, string]> = [['all', '전체'], ...ctypeOptions(type)];
  return (
    <div className="inline-flex flex-wrap rounded-lg border bg-background p-0.5" aria-label="캠페인 유형">
      {options.map(([key, label]) => {
        // 표시 옵션에 없는 '기타'는 데이터가 있을 때만 보인다
        if (key === 'other' && !availability.ctypes.other && ctype !== 'other') return null;
        const empty = key !== 'all' && !availability.ctypes[key] && ctype !== key;
        const cls = cn('rounded-md px-3 py-1 text-sm transition-colors', ctype === key ? on : empty ? disabled : off);
        return empty ? (
          <span key={key} aria-disabled="true" title="이 기간에 데이터가 없습니다" className={cls}>
            {label}
          </span>
        ) : (
          <Link key={key} href={`/ads?${base(range, store)}&type=${type}${key === 'all' ? '' : `&ctype=${key}`}`} aria-current={ctype === key ? 'true' : undefined} className={cls}>
            {label}
          </Link>
        );
      })}
    </div>
  );
}
