import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { chartsQuery, type ChartType } from '@/lib/charts/url';
import { cn } from '@/lib/utils';
import type { ResolvedRange } from '@/lib/queries/range';

const PRESETS = [
  ['today', '오늘'],
  ['7d', '7일'],
  ['30d', '30일'],
] as const;

/**
 * 대시보드 PeriodFilter 와 같은 모양. 대시보드 컴포넌트는 `m`(선택 지표) 파라미터를 보존하지 못해
 * 맞춤 그래프 전용으로 분리했다(링크·폼이 m 을 유지).
 */
export function ChartsPeriodFilter({ range, metricIds, max, chart = 'line' }: { range: ResolvedRange; metricIds: string[]; max: string; chart?: ChartType }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border bg-background p-0.5">
        {PRESETS.map(([key, label]) => (
          <Link
            key={key}
            href={`/charts?${chartsQuery(metricIds, key, chart)}`}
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
      <form method="GET" action="/charts" className="flex flex-wrap items-center gap-1.5">
        <input type="hidden" name="m" value={metricIds.join(',')} />
        {chart !== 'line' ? <input type="hidden" name="chart" value={chart} /> : null}
        <input type="date" name="from" defaultValue={range.from} max={max} required aria-label="시작일" className={cn('h-8 rounded-lg border bg-background px-2 text-sm', range.key === 'custom' && 'border-primary')} />
        <span className="text-muted-foreground">~</span>
        <input type="date" name="to" defaultValue={range.to} max={max} required aria-label="종료일" className={cn('h-8 rounded-lg border bg-background px-2 text-sm', range.key === 'custom' && 'border-primary')} />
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
