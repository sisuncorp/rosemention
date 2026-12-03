import { isDateStr, resolveRange, type ResolvedRange } from '@/lib/queries/range';

export const MAX_VIEW_NAME = 40;

export const CHART_TYPES = ['line', 'bar', 'area'] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export const CHART_TYPE_LABELS: Record<ChartType, string> = { line: '선 그래프', bar: '막대 그래프', area: '누적 영역' };

/** `?chart=` 파싱: line|bar|area 외에는 line. */
export function parseChartType(raw: string | string[] | undefined | null): ChartType {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (CHART_TYPES as readonly string[]).includes(v ?? '') ? (v as ChartType) : 'line';
}

/** 현재 기간 → 저장/URL 용 문자열: 'today' | '7d' | '30d' | 'YYYY-MM-DD~YYYY-MM-DD'. */
export function rangeToParam(r: Pick<ResolvedRange, 'key' | 'from' | 'to'>): string {
  return r.key === 'custom' ? `${r.from}~${r.to}` : r.key;
}

/** 저장된 기간 문자열이 유효한 형식인지. */
export function isValidRangeParam(v: string): boolean {
  if (v === 'today' || v === '7d' || v === '30d') return true;
  const [a, b, ...rest] = v.split('~');
  return rest.length === 0 && isDateStr(a) && isDateStr(b);
}

/** 맞춤 그래프 URL 의 쿼리스트링(앞에 ? 없음). 기간은 range=… 또는 from/to. */
export function chartsQuery(metricIds: string[], rangeParam: string, chart: ChartType = 'line'): string {
  const q = new URLSearchParams();
  q.set('m', metricIds.join(','));
  if (rangeParam.includes('~')) {
    const [from, to] = rangeParam.split('~');
    q.set('from', from);
    q.set('to', to);
  } else {
    q.set('range', rangeParam);
  }
  if (chart !== 'line') q.set('chart', chart);
  return q.toString().replace(/%2C/g, ',');
}

export function resolveRangeParam(v: string, now?: Date): ResolvedRange {
  if (v.includes('~')) {
    const [from, to] = v.split('~');
    return resolveRange({ from, to }, now);
  }
  return resolveRange({ range: v }, now);
}
