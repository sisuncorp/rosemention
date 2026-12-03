import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { dailyStats, events, linkClicks, links, sessions } from '@/db/schema';
import { purgeOld, rollupDay } from './rollup';

let db: Db;
// 2026-10-13 10:00 KST = 01:00Z. Late-evening KST 2026-10-13 23:30 = 14:30Z; 2026-10-14 00:30 KST = 2026-10-13T15:30Z
const D = '2026-10-13';
const at = (iso: string) => new Date(iso);

async function seed() {
  const [link] = await db.insert(links).values({ code: 'c1', name: 'n', destinationUrl: 'https://www.rosamansion.com/', channel: 'SMS' }).returning();
  const [click] = await db.insert(linkClicks).values({ linkId: link.id, clickedAt: new Date('2026-10-13T00:00:00Z') }).returning();
  await db.insert(sessions).values([
    { sessionId: 's1', visitorId: 'v1', channel: 'Instagram', campaign: 'oct', linkClickId: click.id },
    { sessionId: 's2', visitorId: 'v2', channel: 'Direct' },
  ]);
  const base = { isNewVisitor: false, visitCount: 1, deviceType: 'mobile', country: 'KR', region: '11' };
  await db.insert(events).values([
    { ...base, eventType: 'page_view', visitorId: 'v1', sessionId: 's1', pageType: 'main', inapp: 'KakaoTalk', receivedAt: at('2026-10-13T01:00:00Z') },
    { ...base, eventType: 'page_view', visitorId: 'v1', sessionId: 's1', pageType: 'product', receivedAt: at('2026-10-13T01:01:00Z') },
    { ...base, eventType: 'product_view', visitorId: 'v1', sessionId: 's1', pageType: 'product', props: { product_no: '45' }, receivedAt: at('2026-10-13T01:01:00Z') },
    { ...base, eventType: 'add_to_cart', visitorId: 'v1', sessionId: 's1', pageType: 'product', props: { product_no: '45' }, receivedAt: at('2026-10-13T01:02:00Z') },
    { ...base, eventType: 'begin_checkout', visitorId: 'v1', sessionId: 's1', pageType: 'checkout', receivedAt: at('2026-10-13T01:03:00Z') },
    {
      ...base, eventType: 'purchase', visitorId: 'v1', sessionId: 's1', pageType: 'order_complete', receivedAt: at('2026-10-13T01:04:00Z'),
      props: { order_id: 'o1', revenue: 63000, items: [{ product_no: '45', price: 31500, quantity: 2 }] },
    },
    { ...base, eventType: 'page_view', visitorId: 'v2', sessionId: 's2', pageType: 'main', receivedAt: at('2026-10-13T14:30:00Z') },
    // belongs to the next KST day (00:30 KST on 10-14)
    { ...base, eventType: 'page_view', visitorId: 'v3', sessionId: 's3', pageType: 'main', receivedAt: at('2026-10-13T15:30:00Z') },
  ]);
}

const rows = async () =>
  (await db.select().from(dailyStats).where(eq(dailyStats.date, D))).sort((a, b) =>
    (a.dimension + a.key).localeCompare(b.dimension + b.key),
  );
const get = (all: Awaited<ReturnType<typeof rows>>, dim: string, key: string) => all.find((r) => r.dimension === dim && r.key === key);

beforeEach(async () => {
  db = await createTestDb();
  await seed();
});

describe('rollupDay', () => {
  it('computes metrics on a small fixture', async () => {
    await rollupDay(db, D);
    const r = await rows();
    expect(get(r, 'all', 'all')).toMatchObject({ visitors: 2, sessions: 2, pageviews: 3, productViews: 1, addToCarts: 1, checkouts: 1, orders: 1 });
    expect(Number(get(r, 'all', 'all')!.revenue)).toBe(63000);
    expect(get(r, 'channel', 'Instagram')).toMatchObject({ visitors: 1, sessions: 1, pageviews: 2, orders: 1 });
    expect(Number(get(r, 'channel', 'Instagram')!.revenue)).toBe(63000);
    expect(get(r, 'channel', 'Direct')).toMatchObject({ sessions: 1, pageviews: 1, orders: 0 });
    expect(get(r, 'page_type', 'product')!.pageviews).toBe(1);
    expect(get(r, 'device_type', 'mobile')!.visitors).toBe(2);
    expect(get(r, 'inapp', 'none')).toBeTruthy();
    expect(get(r, 'inapp', 'KakaoTalk')!.pageviews).toBe(1);
    expect(get(r, 'region', 'KR:11')).toBeTruthy();
    expect(get(r, 'campaign', 'oct')!.sessions).toBe(1);
    expect(r.filter((x) => x.dimension === 'campaign')).toHaveLength(1);
    expect(r.filter((x) => x.dimension === 'link')).toHaveLength(1);
    const p = get(r, 'product', '45')!;
    expect(p).toMatchObject({ productViews: 1, addToCarts: 1, orders: 1, pageviews: 0 });
    expect(Number(p.revenue)).toBe(63000);
  });

  it('is idempotent', async () => {
    await rollupDay(db, D);
    const first = await rows();
    await rollupDay(db, D);
    expect(await rows()).toEqual(first);
    expect(first.length).toBeGreaterThan(5);
  });

  it('next KST day has only its own event', async () => {
    await rollupDay(db, '2026-10-14');
    const all = (await db.select().from(dailyStats).where(eq(dailyStats.date, '2026-10-14'))).find((r) => r.dimension === 'all');
    expect(all).toMatchObject({ visitors: 1, pageviews: 1 });
  });

  it('rejects malformed dates', async () => {
    await expect(rollupDay(db, "2026-10-13'; drop")).rejects.toThrow();
  });
});

describe('purgeOld', () => {
  it('removes events and clicks older than retention', async () => {
    const now = new Date('2027-01-20T00:00:00Z'); // 99 days after 10-13
    await db.insert(events).values({ eventType: 'page_view', visitorId: 'v9', sessionId: 's9', receivedAt: new Date('2027-01-19T00:00:00Z') });
    const res = await purgeOld(db, now);
    expect(res.events).toBe(8);
    expect((await db.select().from(events)).length).toBe(1);
    expect(res.linkClicks).toBe(1);
    expect((await db.select().from(linkClicks)).length).toBe(0);
  });
});
