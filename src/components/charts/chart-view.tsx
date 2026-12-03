'use client';

import { Download } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ChartData } from '@/lib/charts/data';
import { addDays } from '@/lib/queries/range';
import { CHART_TYPE_LABELS, type ChartType } from '@/lib/charts/url';
import { findOverlaps, getMetric, isAdditive, metricFullLabel, type Metric, type MetricUnit } from '@/lib/charts/metrics';
import { formatKrw, formatNum, formatPct } from '@/lib/format';
import { csvRow } from '@/lib/queries/csv';
import { BAR_COLOR, seriesStyles } from './palette';

const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });

export function formatValue(unit: MetricUnit, v: number | null | undefined): string {
  if (v === null || v === undefined) return '-';
  if (unit === 'krw') return formatKrw(Math.round(v));
  if (unit === 'pct') return formatPct(v);
  return formatNum(Math.round(v * 100) / 100);
}
const tick = (unit: MetricUnit) => (v: number) => (unit === 'pct' ? `${Math.round(v * 100)}%` : compact.format(v));

type Row = Record<string, string | number | null>;

/** 한 번에 그려지는 x축 묶음: 일별 또는(막대 + 31일 초과) 주별. */
type View = { labels: string[]; series: Record<string, Array<number | null>>; weekly: boolean };

function SeriesBlock({ title, kind, metrics, view, styles, height, stacked = false }: { title?: string; kind: ChartType; metrics: Metric[]; view: View; styles: ReturnType<typeof seriesStyles>; height: number; stacked?: boolean }) {
  const rows: Row[] = view.labels.map((label, i) => {
    const r: Row = { day: label };
    for (const m of metrics) r[m.id] = view.series[m.id]?.[i] ?? null;
    return r;
  });
  const hasKrw = metrics.some((m) => m.unit === 'krw');
  const hasCount = metrics.some((m) => m.unit === 'count');
  const hasPct = metrics.some((m) => m.unit === 'pct');
  const hasRank = metrics.some((m) => m.unit === 'rank');
  const byId = new Map(metrics.map((m) => [m.id, m]));
  const margin = { top: 8, right: 8, bottom: 0, left: 0 };
  const axes = [
    <CartesianGrid key="g" strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} vertical={false} />,
    <XAxis key="x" dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11 }} tickLine={false} minTickGap={16} />,
    hasKrw ? <YAxis key="yk" yAxisId="krw" orientation="left" tickFormatter={tick('krw')} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={52} /> : null,
    hasCount ? (
      <YAxis key="yc" yAxisId="count" orientation={hasKrw ? 'right' : 'left'} tickFormatter={tick('count')} allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} />
    ) : null,
    hasPct ? <YAxis key="yp" yAxisId="pct" orientation={hasKrw || hasCount ? 'right' : 'left'} tickFormatter={tick('pct')} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={44} /> : null,
    hasRank ? <YAxis key="yr" yAxisId="rank" orientation="right" tickFormatter={tick('rank')} reversed tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={40} /> : null,
    <Tooltip
      key="t"
      contentStyle={{ fontSize: 12, borderRadius: 8 }}
      formatter={(v, _n, item) => formatValue(byId.get(String(item.dataKey))?.unit ?? 'count', v as number | null)}
      labelFormatter={(l) => (view.weekly ? `${l} ~ ${addDays(String(l), 6)} (주)` : String(l))}
    />,
    <Legend key="l" wrapperStyle={{ fontSize: 12 }} />,
  ];
  const typeLabel = kind === 'bar' ? (view.weekly ? '주별 합계' : '일별 막대') : kind === 'area' ? '누적 영역' : '일별 추이';
  return (
    <div>
      {title ? <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p> : null}
      <div style={{ height }} className="w-full" role="img" aria-label={`${title ?? '지표'} ${typeLabel} 차트`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {kind === 'bar' ? (
            <BarChart data={rows} margin={margin}>
              {axes}
              {metrics.map((m) => (
                <Bar key={m.id} yAxisId={m.unit} dataKey={m.id} name={metricFullLabel(m)} fill={styles[m.id].color} isAnimationActive={false} />
              ))}
            </BarChart>
          ) : kind === 'area' && stacked ? (
            <AreaChart data={rows} margin={margin}>
              {axes}
              {metrics.map((m) => (
                <Area key={m.id} yAxisId={m.unit} dataKey={m.id} name={metricFullLabel(m)} stackId={m.unit} stroke={styles[m.id].color} fill={styles[m.id].color} fillOpacity={0.55} strokeWidth={1.5} type="monotone" isAnimationActive={false} />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={rows} margin={margin}>
              {axes}
              {metrics.map((m) => (
                <Line
                  key={m.id}
                  yAxisId={m.unit}
                  dataKey={m.id}
                  name={metricFullLabel(m)}
                  stroke={styles[m.id].color}
                  strokeDasharray={styles[m.id].dash}
                  strokeWidth={2}
                  dot={view.labels.length <= 31}
                  type="monotone"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function DistributionBars({ metric, rows }: { metric: Metric; rows: ChartData['distributions'][string] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {metricFullLabel(metric)}
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">{metric.distNoun} 수 · 상위 10 + 기타</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <ul className="space-y-1.5" aria-label={`${metricFullLabel(metric)} 분포`}>
            {rows.map((r) => (
              <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-sm sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
                <span className="truncate" title={r.label}>{r.label}</span>
                <span className="h-4 rounded-sm bg-muted" aria-hidden>
                  <span className="block h-full rounded-sm" style={{ width: `${Math.max(1, (r.value / max) * 100)}%`, background: r.label === '기타' ? '#94a3b8' : BAR_COLOR }} />
                </span>
                <span className="text-right tabular-nums text-xs">
                  {formatNum(r.value)} <span className="text-muted-foreground">({formatPct(r.share)})</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-sm text-muted-foreground">이 기간에는 데이터가 없습니다.</p>
        )}
      </CardContent>
    </Card>
  );
}

function tableToCsv(metrics: Metric[], view: View): string {
  const head = csvRow([view.weekly ? '주 시작일(월)' : '날짜', ...metrics.map((m) => `${metricFullLabel(m)}${m.unit === 'pct' ? ' (%)' : ''}`)]);
  const body = view.labels.map((d, i) =>
    csvRow([
      d,
      ...metrics.map((m) => {
        const v = view.series[m.id]?.[i];
        if (v === null || v === undefined) return '';
        return m.unit === 'pct' ? Math.round(v * 10000) / 100 : Math.round(v * 100) / 100;
      }),
    ]),
  );
  return head + body.join('');
}

function downloadCsv(metrics: Metric[], view: View) {
  const blob = new Blob(['\uFEFF' + tableToCsv(metrics, view)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `custom-chart_${view.labels[0]}_${view.labels[view.labels.length - 1]}${view.weekly ? '_weekly' : ''}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ChartView({ data, ids, chart = 'line' }: { data: ChartData; ids: string[]; chart?: ChartType }) {
  const all = ids.map((id) => getMetric(id)).filter((m): m is Metric => !!m);
  const seriesMetrics = all.filter((m) => m.kind === 'series');
  const distMetrics = all.filter((m) => m.kind === 'distribution');
  const styles = seriesStyles(seriesMetrics.map((m) => m.id));
  const weekly = chart === 'bar' && !!data.weekly;
  const view: View = weekly ? { labels: data.weekly!.weeks, series: data.weekly!.series, weekly: true } : { labels: data.days, series: data.series, weekly: false };

  // 선·막대: 비율(pct)만 별도 차트. 누적 영역: 더할 수 있는 지표만 단위별로 쌓고, 비율·단가는 별도 선 차트.
  const area = chart === 'area';
  const main = seriesMetrics.filter((m) => (area ? isAdditive(m) : m.unit !== 'pct' && m.unit !== 'rank'));
  const pct = seriesMetrics.filter((m) => (area ? !isAdditive(m) : m.unit === 'pct' || m.unit === 'rank'));
  const mainKind: ChartType = area ? 'area' : chart;
  const stackKrw = area ? main.filter((m) => m.unit === 'krw') : [];
  const stackCount = area ? main.filter((m) => m.unit === 'count') : [];
  const overlaps = area ? [...findOverlaps(stackKrw), ...findOverlaps(stackCount)] : [];
  const blocks = area ? [stackKrw, stackCount].filter((b) => b.length) : main.length ? [main] : [];
  const blockHeight = (i: number) => (blocks.length + (pct.length ? 1 : 0) === 1 ? 320 : i === 0 ? 288 : 176);

  if (!all.length) {
    return (
      <Card>
        <CardContent className="py-16 text-center text-sm text-muted-foreground">위 패널에서 비교할 지표를 선택하세요.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {seriesMetrics.length ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {weekly ? '주별 합계' : chart === 'bar' ? '일별 막대' : area ? '누적 영역' : '일별 추이'}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{CHART_TYPE_LABELS[chart]}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {weekly ? <p className="text-xs text-muted-foreground">31일을 넘는 기간이라 주별(월요일 시작, KST) 합계로 보여줍니다. 비율 지표는 주 단위 분자·분모를 합한 뒤 나눕니다.</p> : null}
            {overlaps.length ? (
              <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                겹치는 지표가 있어 누적 합계가 실제보다 커집니다: {overlaps.map((g) => g.map((m) => metricFullLabel(m)).join(' + ')).join(' / ')}
              </p>
            ) : null}
            {area && pct.length ? <p className="text-xs text-muted-foreground">비율 지표는 누적하지 않습니다 (아래 별도 선 그래프).</p> : null}
            {blocks.map((b, i) => (
              <SeriesBlock key={i} title={area && blocks.length > 1 ? (b[0].unit === 'krw' ? '금액 지표 (원)' : '개수 지표') : undefined} kind={mainKind} stacked={area} metrics={b} view={view} styles={styles} height={blockHeight(i)} />
            ))}
            {pct.length ? <SeriesBlock title={area ? '비율·단가 지표 (누적 안 함)' : '비율·순위 지표'} kind="line" metrics={pct} view={view} styles={styles} height={blocks.length ? 176 : 320} /> : null}

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">{weekly ? '주별 데이터' : '일별 데이터'}</h3>
                <Button variant="outline" size="sm" onClick={() => downloadCsv(seriesMetrics, view)}>
                  <Download /> CSV 다운로드
                </Button>
              </div>
              <div className="max-h-96 overflow-auto rounded-lg border">
                <table className="w-full min-w-max border-collapse text-sm tabular-nums">
                  <thead className="sticky top-0 bg-muted text-xs">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">{weekly ? '주 시작일(월)' : '날짜'}</th>
                      {seriesMetrics.map((m) => (
                        <th key={m.id} scope="col" className="px-3 py-2 text-right font-medium">
                          <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: styles[m.id].color }} aria-hidden />
                          {metricFullLabel(m)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.labels.map((d, i) => (
                      <tr key={d} className="border-t">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal">{d}</th>
                        {seriesMetrics.map((m) => (
                          <td key={m.id} className="px-3 py-1.5 text-right">{formatValue(m.unit, view.series[m.id]?.[i])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
      {distMetrics.map((m) => (
        <DistributionBars key={m.id} metric={m} rows={data.distributions[m.id] ?? []} />
      ))}
    </div>
  );
}
