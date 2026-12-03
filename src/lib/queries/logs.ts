import { and, desc, eq, gte, ilike, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { events, sessions } from '@/db/schema';
import { addDays, isDateStr, kstDayStartIso, todayKst } from './range';
import { csvRow } from './csv';
import { formatKst } from '@/lib/format';

export const EVENT_TYPES = [
  'page_view',
  'page_leave',
  'product_list_view',
  'product_view',
  'add_to_cart',
  'begin_checkout',
  'purchase',
] as const;
export const PAGE_TYPES = [
  'main',
  'category',
  'product',
  'cart',
  'checkout',
  'order_complete',
  'join',
  'login',
  'board',
  'other',
] as const;
export const DEVICE_TYPES = ['desktop', 'mobile', 'tablet'] as const;
export const INAPP_VALUES = ['KakaoTalk', 'Instagram', 'Facebook', 'NaverApp', 'Line', 'DaumApp', 'Band', 'TikTok'] as const;

export const PAGE_SIZE = 50;
export const EXPORT_MAX_ROWS = 100_000;

export type LogFilters = {
  from: string;
  to: string;
  eventType?: string;
  channel?: string;
  pageType?: string;
  device?: string;
  inapp?: string; // '__none__' = 일반 브라우저
  q?: string;
};

export const NO_INAPP = '__none__';

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Parse URL search params into filters (default period: today). Unknown values are dropped. */
export function parseLogFilters(sp: Raw, now: Date = new Date()): LogFilters {
  const today = todayKst(now);
  let from = one(sp.from);
  let to = one(sp.to);
  if (!isDateStr(from)) from = undefined;
  if (!isDateStr(to)) to = undefined;
  from ??= to ?? today;
  to ??= from;
  if (from > to) [from, to] = [to, from];
  const pick = (v: string | undefined, allowed?: readonly string[]) =>
    v && (!allowed || allowed.includes(v)) ? v : undefined;
  return {
    from,
    to,
    eventType: pick(one(sp.event), EVENT_TYPES),
    channel: one(sp.channel),
    pageType: pick(one(sp.pageType), PAGE_TYPES),
    device: pick(one(sp.device), DEVICE_TYPES),
    inapp: one(sp.inapp) === NO_INAPP ? NO_INAPP : pick(one(sp.inapp), INAPP_VALUES),
    q: one(sp.q)?.slice(0, 200),
  };
}

/** Serialize filters back into URL params (omitting empties). */
export function filtersToParams(f: LogFilters): URLSearchParams {
  const p = new URLSearchParams();
  p.set('from', f.from);
  p.set('to', f.to);
  if (f.eventType) p.set('event', f.eventType);
  if (f.channel) p.set('channel', f.channel);
  if (f.pageType) p.set('pageType', f.pageType);
  if (f.device) p.set('device', f.device);
  if (f.inapp) p.set('inapp', f.inapp);
  if (f.q) p.set('q', f.q);
  return p;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * Event-level conditions shared by the event view and the session view.
 * `sessionLevel`: channel/inapp are filtered on the sessions table instead (omitted here).
 */
export function buildEventConditions(f: LogFilters, opts: { sessionLevel?: boolean } = {}): (SQL | undefined)[] {
  const c: (SQL | undefined)[] = [
    gte(events.receivedAt, new Date(kstDayStartIso(f.from))),
    lt(events.receivedAt, new Date(kstDayStartIso(addDays(f.to, 1)))),
    f.eventType ? eq(events.eventType, f.eventType) : undefined,
    f.pageType ? eq(events.pageType, f.pageType) : undefined,
    f.device ? eq(events.deviceType, f.device) : undefined,
  ];
  if (!opts.sessionLevel) {
    c.push(
      f.channel ? eq(events.channel, f.channel) : undefined,
      f.inapp === NO_INAPP ? sql`${events.inapp} is null` : f.inapp ? eq(events.inapp, f.inapp) : undefined,
    );
  }
  if (f.q) {
    c.push(
      or(
        ilike(events.url, `%${escapeLike(f.q)}%`),
        eq(events.visitorId, f.q),
        sql`${events.props}->>'order_id' = ${f.q}`,
      ),
    );
  }
  return c;
}

export function buildLogWhere(f: LogFilters): SQL | undefined {
  return and(...buildEventConditions(f));
}

export type LogRow = typeof events.$inferSelect;

export async function listLogs(
  db: Db,
  f: LogFilters,
  opts: { cursor?: number | null; limit?: number } = {},
): Promise<{ rows: LogRow[]; nextCursor: number | null }> {
  const limit = opts.limit ?? PAGE_SIZE;
  const where = and(buildLogWhere(f), opts.cursor ? lt(events.id, opts.cursor) : undefined);
  const data = await db.select().from(events).where(where).orderBy(desc(events.id)).limit(limit + 1);
  const hasMore = data.length > limit;
  const page = hasMore ? data.slice(0, limit) : data;
  return { rows: page, nextCursor: hasMore ? page[page.length - 1].id : null };
}

export async function getFilterOptions(db: Db): Promise<{ channels: string[] }> {
  const data = await db.selectDistinct({ channel: sessions.channel }).from(sessions);
  const channels = data.map((d) => d.channel).filter((c): c is string => !!c).sort((a, b) => a.localeCompare(b, 'ko'));
  return { channels };
}

export async function getVisitorTimeline(db: Db, visitorId: string, eventLimit = 1000) {
  const [sess, evs] = await Promise.all([
    db.select().from(sessions).where(eq(sessions.visitorId, visitorId)).orderBy(sessions.startedAt),
    db.select().from(events).where(eq(events.visitorId, visitorId)).orderBy(events.id).limit(eventLimit),
  ]);
  return { sessions: sess, events: evs };
}

export const CSV_COLUMNS: Array<[string, (e: LogRow) => unknown]> = [
  ['id', (e) => e.id],
  ['시각(KST)', (e) => formatKst(e.receivedAt)],
  ['이벤트', (e) => e.eventType],
  ['페이지 종류', (e) => e.pageType],
  ['채널', (e) => e.channel],
  ['인앱', (e) => e.inapp],
  ['기기', (e) => e.deviceType],
  ['OS', (e) => e.os],
  ['브라우저', (e) => e.browser],
  ['국가', (e) => e.country],
  ['지역', (e) => e.region],
  ['방문자ID', (e) => e.visitorId],
  ['세션ID', (e) => e.sessionId],
  ['URL', (e) => e.url],
  ['경로', (e) => e.path],
  ['제목', (e) => e.title],
  ['이전 경로', (e) => e.prevPath],
  ['referrer', (e) => e.referrer],
  ['utm_source', (e) => e.utmSource],
  ['utm_medium', (e) => e.utmMedium],
  ['utm_campaign', (e) => e.utmCampaign],
  ['utm_term', (e) => e.utmTerm],
  ['utm_content', (e) => e.utmContent],
  ['체류(ms)', (e) => e.engagedMs],
  ['props', (e) => e.props],
];

/** Yields CSV chunks (BOM first) using keyset pagination, up to maxRows rows. */
export async function* streamLogsCsv(
  db: Db,
  f: LogFilters,
  maxRows = EXPORT_MAX_ROWS,
  batch = 2000,
): AsyncGenerator<string> {
  yield '﻿' + csvRow(CSV_COLUMNS.map(([h]) => h));
  let cursor: number | null = null;
  let sent = 0;
  while (sent < maxRows) {
    const { rows } = await listLogs(db, f, { cursor, limit: Math.min(batch, maxRows - sent) });
    if (rows.length === 0) break;
    yield rows.map((r) => csvRow(CSV_COLUMNS.map(([, get]) => get(r)))).join('');
    sent += rows.length;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batch) break;
  }
}
