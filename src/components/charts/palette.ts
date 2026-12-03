import { getMetric, type MediumKey } from '@/lib/charts/metrics';

/** 같은 매체는 같은 색 계열(명도 차이) + 선 모양(실선/파선/점선)으로도 구분해 색에 의존하지 않게 한다. */
const FAMILY: Record<MediumKey, string[]> = {
  cafe24: ['#1d4ed8', '#60a5fa', '#1e3a8a', '#0ea5e9'],
  smartstore: ['#0d9488', '#34d399', '#047857', '#65a30d'],
  coupang: ['#64748b', '#94a3b8', '#475569', '#cbd5e1'],
  ads_search: ['#d97706', '#fbbf24', '#92400e', '#ea580c'],
  ads_display: ['#9333ea', '#c084fc', '#6b21a8', '#e11d48'],
};
const DASH = [undefined, '6 3', '2 3', '8 3 2 3'] as const;

export type SeriesStyle = { color: string; dash: string | undefined };

/** 선택된 id 순서대로, 매체별 n번째 지표에 해당 계열의 n번째 색/선 모양을 준다. */
export function seriesStyles(ids: string[]): Record<string, SeriesStyle> {
  const count: Partial<Record<MediumKey, number>> = {};
  const out: Record<string, SeriesStyle> = {};
  for (const id of ids) {
    const m = getMetric(id);
    if (!m) continue;
    const i = count[m.medium] ?? 0;
    count[m.medium] = i + 1;
    out[id] = { color: FAMILY[m.medium][i % 4], dash: DASH[i % 4] };
  }
  return out;
}
export const BAR_COLOR = '#2563eb';
