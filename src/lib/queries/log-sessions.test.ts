import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { events, sessions } from '@/db/schema';
import { getSessionEvents, listSessions } from './log-sessions';
import { parseLogFilters } from './logs';
import { NOW, kst, seedFixture } from './test-fixture';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixture(db);
});

const f = (sp: Record<string, string>) => parseLogFilters({ from: '2026-10-12', to: '2026-10-14', ...sp }, NOW);
const ids = (r: { rows: { sessionId: string }[] }) => r.rows.map((x) => x.sessionId);

describe('listSessions', () => {
  it('orders newest first and aggregates counts', async () => {
    const r = await listSessions(db, f({}));
    expect(ids(r)).toEqual(['s2', 's1', 's4', 's3', 's5']);
    expect(r.nextCursor).toBeNull();
    const s1 = r.rows.find((x) => x.sessionId === 's1')!;
    expect(s1).toMatchObject({ pageviews: 1, productViews: 1, addToCarts: 1, purchases: 1, revenue: 31500, deviceType: 'mobile' });
    const s2 = r.rows.find((x) => x.sessionId === 's2')!;
    expect(s2).toMatchObject({ pageviews: 1, productViews: 1, addToCarts: 0, purchases: 0, revenue: 0, deviceType: 'desktop' });
  });

  it('filters by event, channel, q and date range', async () => {
    expect(ids(await listSessions(db, f({ event: 'purchase' })))).toEqual(['s1', 's4', 's5']);
    expect(ids(await listSessions(db, f({ channel: 'Direct' })))).toEqual(['s4']);
    expect(ids(await listSessions(db, f({ inapp: 'Instagram' })))).toEqual(['s2']);
    expect(ids(await listSessions(db, f({ inapp: '__none__' })))).toEqual(['s1', 's4', 's3', 's5']);
    expect(ids(await listSessions(db, f({ device: 'desktop' })))).toEqual(['s2']);
    expect(ids(await listSessions(db, f({ q: 'A2' })))).toEqual(['s4']);
    expect(ids(await listSessions(db, f({ from: '2026-10-14', to: '2026-10-14' })))).toEqual(['s2', 's1']);
  });

  it('keyset-paginates without duplicates or skips, including started_at ties', async () => {
    const t = kst('2026-10-14T13:00:00');
    const tie = ['t1', 't2', 't3', 't4', 't5'];
    await db.insert(sessions).values(tie.map((id) => ({ sessionId: id, visitorId: 'vt', startedAt: t, lastSeenAt: t, channel: 'Tie' })));
    await db.insert(events).values(tie.map((id) => ({ eventType: 'page_view', receivedAt: t, visitorId: 'vt', sessionId: id })));
    const all = ids(await listSessions(db, f({}), { limit: 100 }));
    expect(all).toHaveLength(10);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i++) {
      const p = await listSessions(db, f({}), { limit: 3, cursor });
      seen.push(...ids(p));
      cursor = p.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(10);
    expect(await listSessions(db, f({}), { cursor: 'garbage' })).toBeTruthy();
  });
});

describe('getSessionEvents', () => {
  it('returns events ascending', async () => {
    const evs = await getSessionEvents(db, 's1');
    expect(evs.map((e) => e.eventType)).toEqual(['page_view', 'product_view', 'add_to_cart', 'begin_checkout', 'purchase']);
    expect(await getSessionEvents(db, 'nope')).toEqual([]);
  });
});

describe('session events route', () => {
  it('returns 401 without an admin', async () => {
    vi.resetModules();
    vi.doMock('@/lib/auth/session', () => ({ getCurrentAdmin: async () => null }));
    const { GET } = await import('@/app/api/logs/session/[sessionId]/route');
    const res = await GET(new Request('http://x/api/logs/session/s1'), { params: Promise.resolve({ sessionId: 's1' }) });
    expect(res.status).toBe(401);
    vi.doUnmock('@/lib/auth/session');
  });
});
