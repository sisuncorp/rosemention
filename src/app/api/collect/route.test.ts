import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, setDbForTests, type Db } from '@/db/client';
import { events, linkClicks, links, sessions, visitors } from '@/db/schema';
import { resetRateLimit } from '@/lib/ingest/rateLimit';
import { POST } from './route';

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const KAKAO_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.0.0';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  setDbForTests(db);
  resetRateLimit();
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request('http://localhost/api/collect', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: {
        origin: 'https://www.rosamansion.com',
        'user-agent': CHROME_UA,
        'x-forwarded-for': '1.2.3.4',
        'x-vercel-ip-country': 'KR',
        'x-vercel-ip-country-region': '11',
        'content-type': 'text/plain',
        ...headers,
      },
    }),
  );
}

const T0 = Date.now();
const payload = (events: unknown[], over: Record<string, unknown> = {}) => ({
  v: 1,
  vid: 'visitor-0001',
  sid: 'session-0001',
  isNewVisitor: true,
  visitCount: 1,
  sessionStart: true,
  ft: null,
  lt: null,
  events,
  ...over,
});
const ev = (t: string, url: string, over: Record<string, unknown> = {}) => ({ t, ts: T0, url, ...over });

describe('POST /api/collect', () => {
  it('stores a valid batch and upserts session + visitor', async () => {
    const res = await post(
      payload(
        [
          ev('page_view', 'https://www.rosamansion.com/?utm_source=instagram&utm_medium=social&utm_campaign=oct', { title: 'Home' }),
          ev('product_view', 'https://www.rosamansion.com/product/x/45/', { props: { product_no: '45' } }),
        ],
        { ft: { utm: { source: 'instagram', medium: 'social' }, landing: 'x', ts: T0 } },
      ),
    );
    expect(res.status).toBe(204);
    const evs = await db.select().from(events).orderBy(events.id);
    expect(evs).toHaveLength(2);
    expect(evs[0].channel).toBe('Instagram');
    expect(evs[0].country).toBe('KR');
    expect(evs[0].ipHash).toMatch(/^[0-9a-f]{64}$/);
    const [s] = await db.select().from(sessions);
    expect(s).toMatchObject({ channel: 'Instagram', campaign: 'oct', pageviews: 1, landingPath: expect.stringContaining('/') });
    const [v] = await db.select().from(visitors);
    expect(v).toMatchObject({ visitorId: 'visitor-0001', visitCount: 1, firstChannel: 'Instagram' });
  });

  it('upserts across two batches (direct later page does not overwrite channel)', async () => {
    await post(payload([ev('page_view', 'https://www.rosamansion.com/?utm_source=naver&utm_medium=cpc')]));
    const lt = { utm: { source: 'naver', medium: 'cpc' }, landing: 'x', ts: T0 };
    await post(
      payload(
        [ev('page_view', 'https://www.rosamansion.com/a', { ts: T0 + 5000 }), ev('page_leave', 'https://www.rosamansion.com/a', { ts: T0 + 9000, engagedMs: 4000 })],
        { isNewVisitor: false, visitCount: 2, sessionStart: false, lt },
      ),
    );
    const [s] = await db.select().from(sessions);
    expect(s.channel).toBe('Naver 광고');
    expect(s.pageviews).toBe(2);
    expect(s.lastSeenAt.getTime()).toBe(T0 + 9000);
    expect(s.startedAt.getTime()).toBe(T0);
    const [v] = await db.select().from(visitors);
    expect(v.visitCount).toBe(2);
    expect((await db.select().from(events)).length).toBe(3);
    // a later touch overwrites
    await post(payload([ev('page_view', 'https://www.rosamansion.com/?utm_source=kakao&utm_medium=social', { ts: T0 + 20000 })]));
    const [s2] = await db.select().from(sessions);
    expect(s2.channel).toBe('카카오톡');
  });

  it('rejects disallowed origin / missing origin with 403 and stores nothing', async () => {
    expect((await post(payload([ev('page_view', 'https://x.com/')]), { origin: 'https://evil.com' })).status).toBe(403);
    expect((await post(payload([ev('page_view', 'https://x.com/')]), { origin: '' })).status).toBe(403);
    expect((await db.select().from(events)).length).toBe(0);
  });

  it('accepts Referer when Origin is absent', async () => {
    const res = await post(payload([ev('page_view', 'https://www.rosamansion.com/')]), {
      origin: '',
      referer: 'https://m.rosamansion.com/index.html',
    });
    expect(res.status).toBe(204);
    expect((await db.select().from(events)).length).toBe(1);
  });

  it('bot UA -> 204 and nothing stored', async () => {
    const res = await post(payload([ev('page_view', 'https://www.rosamansion.com/')]), {
      'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    });
    expect(res.status).toBe(204);
    expect((await db.select().from(events)).length).toBe(0);
  });

  it('oversize body -> 413 (documented choice)', async () => {
    const res = await post(payload([ev('page_view', 'https://www.rosamansion.com/', { title: 'x'.repeat(70_000) })]));
    expect(res.status).toBe(413);
    expect((await db.select().from(events)).length).toBe(0);
  });

  it('invalid JSON / schema -> 204, nothing stored; invalid events dropped individually', async () => {
    expect((await post('not json')).status).toBe(204);
    expect((await post({ v: 2 })).status).toBe(204);
    const res = await post(payload([{ t: 'bad' }, ev('page_view', 'https://www.rosamansion.com/')]));
    expect(res.status).toBe(204);
    expect((await db.select().from(events)).length).toBe(1);
  });

  it('duplicate purchase is stored once; session has_purchase/revenue set once', async () => {
    const purchase = (ts: number) =>
      ev('purchase', 'https://www.rosamansion.com/order/order_result.html', {
        ts,
        props: { order_id: '20261014-0000123', revenue: 31500, items: [{ product_no: '45', price: 31500, quantity: 1 }] },
      });
    await post(payload([ev('page_view', 'https://www.rosamansion.com/order/order_result.html'), purchase(T0)]));
    await post(payload([purchase(T0 + 1000)], { sessionStart: false }));
    const purchases = (await db.select().from(events)).filter((e) => e.eventType === 'purchase');
    expect(purchases).toHaveLength(1);
    const [s] = await db.select().from(sessions);
    expect(s.hasPurchase).toBe(true);
    expect(Number(s.revenue)).toBe(31500);
  });

  it('purchase with null revenue is stored without revenue; session revenue unchanged', async () => {
    await post(
      payload([
        ev('page_view', 'https://www.rosamansion.com/order/order_result.html'),
        ev('purchase', 'https://www.rosamansion.com/order/order_result.html', { props: { order_id: 'NR-1', revenue: null, items: [] } }),
      ]),
    );
    const [p] = (await db.select().from(events)).filter((e) => e.eventType === 'purchase');
    expect((p.props as { revenue: unknown }).revenue).toBeNull();
    const [s] = await db.select().from(sessions);
    expect(s.hasPurchase).toBe(true);
    expect(Number(s.revenue)).toBe(0);
  });

  it('_lid resolves link channel and link_click_id', async () => {
    const [link] = await db
      .insert(links)
      .values({ code: 'abc123', name: 'n', destinationUrl: 'https://www.rosamansion.com/', channel: '문자메시지' })
      .returning();
    const [click] = await db.insert(linkClicks).values({ linkId: link.id }).returning();
    await post(payload([ev('page_view', `https://www.rosamansion.com/?utm_source=sms&_lid=${click.id}`)], { ua: undefined }), {
      'user-agent': KAKAO_UA,
    });
    const [e] = await db.select().from(events);
    expect(e.channel).toBe('문자메시지');
    expect(e.linkClickId).toBe(click.id);
    const [s] = await db.select().from(sessions).where(eq(sessions.sessionId, 'session-0001'));
    expect(s.channel).toBe('문자메시지');
    expect(s.linkClickId).toBe(click.id);
    expect(s.inapp).toBe('KakaoTalk');
  });

  it('rate limit: 429 after 120 requests per minute per ip', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) last = (await post('x')).status;
    expect(last).toBe(429);
  });

  it('internal DB error still returns 204', async () => {
    setDbForTests({
      select: () => {
        throw new Error('boom');
      },
    } as unknown as Db);
    const res = await post(payload([ev('page_view', 'https://www.rosamansion.com/?_lid=11111111-1111-4111-8111-111111111111')]));
    expect(res.status).toBe(204);
  });
});
