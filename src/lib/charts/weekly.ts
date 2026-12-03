import { addDays } from '@/lib/queries/range';
import type { Metric, Raw } from './metrics';

/** 31일을 넘는 기간의 막대 그래프는 주별(월요일 시작, KST) 합계로 묶는다. */
export const WEEKLY_THRESHOLD_DAYS = 31;

/** KST 달력일(YYYY-MM-DD)이 속한 주의 월요일. */
export function weekStartOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0=일
  return addDays(day, -((dow + 6) % 7));
}

export type WeekBucket = { start: string; days: string[] };

/** 연속된 일자 배열을 주(월~일) 단위로 묶는다. 기간 양끝 주는 일부 요일만 포함할 수 있다. */
export function weekBuckets(days: string[]): WeekBucket[] {
  const out: WeekBucket[] = [];
  for (const d of days) {
    const start = weekStartOf(d);
    const last = out[out.length - 1];
    if (last && last.start === start) last.days.push(d);
    else out.push({ start, days: [d] });
  }
  return out;
}

/** 여러 날의 원시합을 키별로 더한다(없는 날은 0). */
export function sumRaws(raws: Array<Raw | undefined>): Raw {
  const out: Raw = {};
  for (const r of raws) if (r) for (const [k, v] of Object.entries(r)) out[k] = (out[k] ?? 0) + v;
  return out;
}

/** 주별 값: 분자·분모를 주 단위로 먼저 합산한 뒤 지표 산식을 적용(비율은 평균의 평균이 아님). */
export function computeWeeklySeries(metric: Metric, rawByDay: Map<string, Raw>, buckets: WeekBucket[]): Array<number | null> {
  const fn = metric.value;
  if (!fn) return buckets.map(() => null);
  return buckets.map((b) => fn(sumRaws(b.days.map((d) => rawByDay.get(d)))));
}
