import { sql, type SQL } from 'drizzle-orm';
import { RAW_RETENTION_DAYS, TIMEZONE } from '@/lib/config';

export type DateRange = { from: string; to: string };
export type ResolvedRange = DateRange & {
  key: string; // 'today' | '7d' | '30d' | 'custom'
  days: number;
  prev: DateRange;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Today's date (YYYY-MM-DD) in Asia/Seoul. */
export function todayKst(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(date: string, n: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS);
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Start instant (ISO) of a KST calendar day. */
export function kstDayStartIso(date: string): string {
  return new Date(`${date}T00:00:00+09:00`).toISOString();
}

/** Resolve `?range=7d` / `?from=&to=` into a validated range (max RAW_RETENTION_DAYS, default 7d). */
export function resolveRange(
  params: { range?: string | null; from?: string | null; to?: string | null },
  now: Date = new Date(),
): ResolvedRange {
  const today = todayKst(now);
  let key = '7d';
  let from = addDays(today, -6);
  let to = today;
  if (isDateStr(params.from) && isDateStr(params.to)) {
    key = 'custom';
    from = params.from;
    to = params.to;
    if (from > to) [from, to] = [to, from];
    if (to > today) to = today;
    if (from > to) from = to;
    if (diffDays(from, to) + 1 > RAW_RETENTION_DAYS) from = addDays(to, -(RAW_RETENTION_DAYS - 1));
  } else if (params.range === 'today') {
    key = 'today';
    from = today;
  } else if (params.range === '30d') {
    key = '30d';
    from = addDays(today, -29);
  }
  const days = diffDays(from, to) + 1;
  return { key, from, to, days, prev: { from: addDays(from, -days), to: addDays(from, -1) } };
}

/** SQL predicate: column falls within the KST calendar days [from, to]. */
export function inRange(col: SQL | string, r: DateRange): SQL {
  const c = typeof col === 'string' ? sql.raw(col) : col;
  return sql`${c} >= ${kstDayStartIso(r.from)}::timestamptz and ${c} < ${kstDayStartIso(addDays(r.to, 1))}::timestamptz`;
}
