import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { VendorMode } from '@/lib/naver/vendor';
import type { Attribution, Store } from '@/lib/queries/dashboard';
import type { ResolvedRange } from '@/lib/queries/range';

const PRESETS = [
  ['today', '오늘'],
  ['7d', '7일'],
  ['30d', '30일'],
] as const;

export function PeriodFilter({
  range,
  attr,
  store,
  vendor = 'include',
  max,
  path = '/',
  extra = {},
}: {
  range: ResolvedRange;
  attr: Attribution;
  store: Store;
  vendor?: VendorMode;
  max: string;
  path?: string;
  extra?: Record<string, string>;
}) {
  const xq = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  const attrQ = `${attr === 'first' ? '&attr=first' : ''}${store === 'all' ? '' : `&store=${store}`}${vendor === 'exclude' ? '&vendor=exclude' : ''}${xq}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border bg-background p-0.5">
        {PRESETS.map(([key, label]) => (
          <Link
            key={key}
            href={`${path}?range=${key}${attrQ}`}
            aria-current={range.key === key ? 'true' : undefined}
            className={cn(
              'rounded-md px-3 py-1 text-sm transition-colors',
              range.key === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </Link>
        ))}
      </div>
      <form method="GET" action={path} className="flex flex-wrap items-center gap-1.5">
        {attr === 'first' ? <input type="hidden" name="attr" value="first" /> : null}
        {store !== 'all' ? <input type="hidden" name="store" value={store} /> : null}
        {vendor === 'exclude' ? <input type="hidden" name="vendor" value="exclude" /> : null}
        {Object.entries(extra).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <input
          type="date"
          name="from"
          defaultValue={range.from}
          max={max}
          required
          aria-label="시작일"
          className={cn('h-8 rounded-lg border bg-background px-2 text-sm', range.key === 'custom' && 'border-primary')}
        />
        <span className="text-muted-foreground">~</span>
        <input
          type="date"
          name="to"
          defaultValue={range.to}
          max={max}
          required
          aria-label="종료일"
          className={cn('h-8 rounded-lg border bg-background px-2 text-sm', range.key === 'custom' && 'border-primary')}
        />
        <Button type="submit" variant="outline" size="sm">
          적용
        </Button>
      </form>
      <span className="text-xs text-muted-foreground tabular-nums">
        {range.from} ~ {range.to} (KST, 최대 90일)
      </span>
    </div>
  );
}
