import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { events, sessions } from '@/db/schema';
import { buildEventConditions, NO_INAPP, PAGE_SIZE, type LogFilters, type LogRow } from './logs';

export const SESSION_EVENTS_MAX = 500;

export type SessionRow = {
  sessionId: string;
  visitorId: string;
  startedAt: Date;
  channel: string | null;
  inapp: string | null;
  landingPath: string | null;
  deviceType: string | null;
  pageviews: number;
  productViews: number;
  addToCarts: number;
  purchases: number;
  revenue: number;
};

/** Cursor = "<started_at as full-precision text>|<session_id>". */
const CURSOR_TS = /^\d{4}-\d{2}-\d{2}[ T][\d:.]+(Z|[+-]\d{2}(:?\d{2})?)$/;
export function parseSessionCursor(raw: string | null | undefined): { ts: string; id: string } | null {
  if (!raw) return null;
  const i = raw.indexOf('|');
  if (i < 0) return null;
  const ts = raw.slice(0, i);
  const id = raw.slice(i + 1);
  return CURSOR_TS.test(ts) && id ? { ts, id } : null;
}

export function buildSessionWhere(f: LogFilters): SQL | undefined {
  const evWhere = and(eq(events.sessionId, sessions.sessionId), ...buildEventConditions(f, { sessionLevel: true }));
  return and(
    f.channel ? eq(sessions.channel, f.channel) : undefined,
    f.inapp === NO_INAPP ? sql`${sessions.inapp} is null` : f.inapp ? eq(sessions.inapp, f.inapp) : undefined,
    sql`exists (select 1 from ${events} where ${evWhere})`,
  );
}

export async function listSessions(
  db: Db,
  f: LogFilters,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<{ rows: SessionRow[]; nextCursor: string | null }> {
  const limit = opts.limit ?? PAGE_SIZE;
  const cur = parseSessionCursor(opts.cursor);
  const where = and(
    buildSessionWhere(f),
    cur ? sql`(${sessions.startedAt}, ${sessions.sessionId}) < (${cur.ts}::timestamptz, ${cur.id})` : undefined,
  );
  const data = await db
    .select({
      sessionId: sessions.sessionId,
      visitorId: sessions.visitorId,
      startedAt: sessions.startedAt,
      startedAtText: sql<string>`${sessions.startedAt}::text`,
      channel: sessions.channel,
      inapp: sessions.inapp,
      landingPath: sessions.landingPath,
      revenue: sessions.revenue,
    })
    .from(sessions)
    .where(where)
    .orderBy(desc(sessions.startedAt), desc(sessions.sessionId))
    .limit(limit + 1);
  const hasMore = data.length > limit;
  const page = hasMore ? data.slice(0, limit) : data;
  if (page.length === 0) return { rows: [], nextCursor: null };

  const agg = await db
    .select({
      sessionId: events.sessionId,
      deviceType: sql<string | null>`(array_agg(${events.deviceType} order by ${events.id}))[1]`,
      pageviews: sql<number>`count(*) filter (where ${events.eventType} = 'page_view')::int`,
      productViews: sql<number>`count(*) filter (where ${events.eventType} = 'product_view')::int`,
      addToCarts: sql<number>`count(*) filter (where ${events.eventType} = 'add_to_cart')::int`,
      purchases: sql<number>`count(*) filter (where ${events.eventType} = 'purchase')::int`,
    })
    .from(events)
    .where(inArray(events.sessionId, page.map((p) => p.sessionId)))
    .groupBy(events.sessionId);
  const byId = new Map(agg.map((a) => [a.sessionId, a]));

  const rows: SessionRow[] = page.map((p) => {
    const a = byId.get(p.sessionId);
    return {
      sessionId: p.sessionId,
      visitorId: p.visitorId,
      startedAt: p.startedAt,
      channel: p.channel,
      inapp: p.inapp,
      landingPath: p.landingPath,
      deviceType: a?.deviceType ?? null,
      pageviews: a?.pageviews ?? 0,
      productViews: a?.productViews ?? 0,
      addToCarts: a?.addToCarts ?? 0,
      purchases: a?.purchases ?? 0,
      revenue: Number(p.revenue),
    };
  });
  const last = page[page.length - 1];
  return { rows, nextCursor: hasMore ? `${last.startedAtText}|${last.sessionId}` : null };
}

/** All events of a session, chronological (ASC), capped. */
export async function getSessionEvents(db: Db, sessionId: string, limit = SESSION_EVENTS_MAX): Promise<LogRow[]> {
  return db
    .select()
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .orderBy(asc(events.receivedAt), asc(events.id))
    .limit(Math.min(limit, SESSION_EVENTS_MAX));
}
