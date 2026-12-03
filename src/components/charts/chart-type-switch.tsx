'use client';

import { useRouter } from 'next/navigation';
import { useRef, useTransition, type KeyboardEvent } from 'react';
import { CHART_TYPES, CHART_TYPE_LABELS, chartsQuery, type ChartType } from '@/lib/charts/url';
import { cn } from '@/lib/utils';

/** 선 / 막대 / 누적 영역 전환(radiogroup). 방향키로 이동·선택, URL `chart` 파라미터로 유지. */
export function ChartTypeSwitch({ chart, metricIds, rangeParam }: { chart: ChartType; metricIds: string[]; rangeParam: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function select(next: ChartType) {
    if (next === chart) return;
    startTransition(() => router.replace(`/charts?${chartsQuery(metricIds, rangeParam, next)}`, { scroll: false }));
  }
  function onKey(e: KeyboardEvent, i: number) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const j = (i + step + CHART_TYPES.length) % CHART_TYPES.length;
    refs.current[j]?.focus();
    select(CHART_TYPES[j]);
  }

  return (
    <div role="radiogroup" aria-label="그래프 종류" className={cn('inline-flex rounded-lg border bg-background p-0.5', pending && 'opacity-70')}>
      {CHART_TYPES.map((t, i) => (
        <button
          key={t}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={chart === t}
          tabIndex={chart === t ? 0 : -1}
          onClick={() => select(t)}
          onKeyDown={(e) => onKey(e, i)}
          className={cn(
            'rounded-md px-3 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
            chart === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {CHART_TYPE_LABELS[t]}
        </button>
      ))}
    </div>
  );
}
