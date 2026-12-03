'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { GROUPS, MAX_DISTRIBUTIONS, MAX_SERIES, MEDIUMS, METRICS, getMetric, metricFullLabel } from '@/lib/charts/metrics';
import { chartsQuery, type ChartType } from '@/lib/charts/url';
import { cn } from '@/lib/utils';

/** 지표 선택 패널: 판매채널 | 광고채널 머리글 아래 매체별 열. 접으면 선택한 지표가 칩으로 남는다. */
export function MetricTree({ selected, rangeParam, chart }: { selected: string[]; rangeParam: string; chart: ChartType }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [ids, setIds] = useState(selected);
  const [open, setOpen] = useState(true);
  const key = selected.join(',');
  useEffect(() => setIds(key ? key.split(',') : []), [key]);

  const nSeries = ids.filter((i) => getMetric(i)?.kind === 'series').length;
  const nDist = ids.length - nSeries;

  function apply(next: string[]) {
    setIds(next);
    startTransition(() => router.replace(`/charts?${chartsQuery(next, rangeParam, chart)}`, { scroll: false }));
  }
  const toggle = (id: string) => apply(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  return (
    <section aria-label="지표 선택" className={cn('rounded-xl border bg-card text-card-foreground', pending && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs text-muted-foreground">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-1 text-sm font-medium text-foreground">
          지표 선택
          <ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90')} />
        </button>
        <span>
          선택 {ids.length}개 · 선 {nSeries}/{MAX_SERIES} · 분포 {nDist}/{MAX_DISTRIBUTIONS}
        </span>
        {ids.length > 0 ? (
          <button type="button" className="underline" onClick={() => apply([])}>
            모두 해제
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="grid gap-x-4 gap-y-3 border-t px-3 py-3 md:grid-cols-[3fr_2fr]">
          {GROUPS.map((grp) => {
            const meds = MEDIUMS.filter((m) => m.group === grp.key);
            return (
              <div key={grp.key}>
                <h3 className="mb-1.5 border-b pb-1 text-sm font-semibold">{grp.label}</h3>
                <div className={cn('grid grid-cols-2 gap-x-3 gap-y-2', grp.key === 'sales' ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
                  {meds.map((med) => (
                    <fieldset key={med.key} className="min-w-0">
                      <legend className="mb-0.5 text-xs font-semibold">{med.label}</legend>
                      <ul>
                        {METRICS.filter((m) => m.medium === med.key).map((m) => {
                          const checked = ids.includes(m.id);
                          const full = !checked && (m.kind === 'series' ? nSeries >= MAX_SERIES : nDist >= MAX_DISTRIBUTIONS);
                          const disabled = !m.enabled || full;
                          const note = !m.enabled ? m.disabledReason : full ? '선택 한도' : undefined;
                          return (
                            <li key={m.id}>
                              <label
                                title={note ? `${note} — ${m.definition}` : m.definition}
                                className={cn('flex items-center gap-1.5 rounded px-0.5 py-0.5 text-xs leading-tight', disabled ? 'cursor-not-allowed text-muted-foreground/60' : 'cursor-pointer hover:bg-muted')}
                              >
                                <input type="checkbox" className="size-3.5 shrink-0 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={() => toggle(m.id)} />
                                <span className="min-w-0 flex-1 break-keep">{m.label}</span>
                                {note ? <span className="shrink-0 rounded bg-muted px-1 text-[10px]">{note}</span> : null}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </fieldset>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : ids.length ? (
        <ul className="flex flex-wrap gap-1.5 border-t px-3 py-2">
          {ids.map((id) => {
            const m = getMetric(id);
            if (!m) return null;
            return (
              <li key={id} className="inline-flex items-center gap-1 rounded-full border bg-background py-0.5 pl-2 pr-1 text-xs">
                {metricFullLabel(m)}
                <button type="button" aria-label={`${metricFullLabel(m)} 해제`} onClick={() => toggle(id)} className="rounded-full p-0.5 hover:bg-muted">
                  <X className="size-3" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
