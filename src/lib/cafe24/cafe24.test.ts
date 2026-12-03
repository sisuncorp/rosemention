import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { cafe24Orders, cafe24Tokens, events } from '@/db/schema';
import { getDashboard } from '@/lib/queries/dashboard';
import { resolveRange } from '@/lib/queries/range';
import { NOW, kst, seedFixture } from '@/lib/queries/test-fixture';
import { accessToken, authorizeUrl, getToken, parseKstTimestamp, type Cafe24Client, type Cafe24Config } from './client';
import { classifyEasypay, isSubscriptionOrder, mapCafe24Order } from './map';
import { getCafe24SyncState, syncCafe24 } from './sync';

const CFG: Cafe24Config = { clientId: 'cid', clientSecret: 'sec', mallId: 'mall', redirectUri: 'https://app.test/api/cafe24/callback' };

/** Shape of a Cafe24 /admin/orders element with personal data replaced by placeholders. */
const order = (id: string, over: Record<string, unknown> = {}) => ({
  order_id: id,
  order_date: '2026-10-14T10:00:00+09:00',
  payment_date: '2026-10-14T10:00:30+09:00',
  payment_amount: '30000.00',
  paid: 'T',
  canceled: 'F',
  payment_method: ['card'],
  payment_method_name: ['신용카드'],
  easypay_name: '',
  billing_name: '홍길동',
  member_id: 'buyer01',
  member_email: 'a@b.c',
  ...over,
});

describe('classifyEasypay / mapCafe24Order', () => {
  it('detects Kakao Pay and Naver Pay from any descriptor', () => {
    expect(classifyEasypay(['카카오페이'])).toBe('kakaopay');
    expect(classifyEasypay([null, 'kakaopay'])).toBe('kakaopay');
    expect(classifyEasypay(['네이버 페이'])).toBe('naverpay');
    expect(classifyEasypay(['NCHECKOUT'])).toBe('naverpay');
    expect(classifyEasypay(['신용카드', 'card'])).toBeNull();
  });
  it('flags auto-payment (정기결제) orders', () => {
    expect(isSubscriptionOrder(order('S1', { subscription: 'T' }))).toBe(true);
    expect(isSubscriptionOrder(order('S2', { subscription: 'F' }))).toBe(false);
    expect(mapCafe24Order(order('S3', { subscription: 'T' }))?.subscription).toBe(true);
  });
  it('keeps payment fields and drops buyer data', () => {
    const row = mapCafe24Order(order('20261014-0000001', { easypay_name: '카카오페이' }))!;
    expect(row).toMatchObject({ orderId: '20261014-0000001', paymentAmount: '30000', paid: true, canceled: false, easypay: 'kakaopay' });
    expect(row.orderDate?.toISOString()).toBe('2026-10-14T01:00:00.000Z');
    const json = JSON.stringify(row);
    expect(json).not.toContain('홍길동');
    expect(json).not.toContain('buyer01');
    expect(json).not.toContain('a@b.c');
  });
});

describe('oauth', () => {
  it('builds the authorize url with the read_order scope', () => {
    const u = new URL(authorizeUrl(CFG, 'st'));
    expect(u.origin).toBe('https://mall.cafe24api.com');
    expect(u.searchParams.get('scope')).toBe('mall.read_order');
    expect(u.searchParams.get('redirect_uri')).toBe(CFG.redirectUri);
  });

  it('reuses a valid access token and stores the rotated refresh token', async () => {
    const db = await createTestDb();
    const now = new Date('2026-10-14T00:00:00Z');
    await db.insert(cafe24Tokens).values({ mallId: 'mall', accessToken: 'a1', accessExpiresAt: new Date(now.getTime() + 3600_000), refreshToken: 'r1' });
    let calls = 0;
    const fetcher = async (_url: string, init: { body?: string }) => {
      calls++;
      expect(init.body).toContain('refresh_token=r1');
      return { status: 200, json: async () => ({ access_token: 'a2', expires_at: '2026-10-14T11:00:00.000', refresh_token: 'r2', refresh_token_expires_at: '2026-10-28T09:00:00.000' }) };
    };
    expect(await accessToken(db, CFG, fetcher, now)).toBe('a1');
    expect(calls).toBe(0);
    expect(await accessToken(db, CFG, fetcher, new Date(now.getTime() + 3600_000))).toBe('a2');
    expect(calls).toBe(1);
    const saved = await getToken(db, 'mall');
    expect(saved?.refreshToken).toBe('r2');
    expect(saved?.accessExpiresAt?.toISOString()).toBe('2026-10-14T02:00:00.000Z');
    expect(parseKstTimestamp('2026-10-14T11:00:00+00:00')?.toISOString()).toBe('2026-10-14T11:00:00.000Z');
  });
});

describe('syncCafe24', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('re-reads from 3 days before the cursor day through today and upserts', async () => {
    const seen: Array<Record<string, string | number> | undefined> = [];
    const client: Cafe24Client = {
      async get(_path, params) {
        seen.push(params);
        return (params?.offset === 0 ? { orders: [order('O1'), order('O2', { canceled: 'T' })] } : { orders: [] }) as never;
      },
    };
    const r = await syncCafe24(db, { client, now: () => new Date('2026-10-14T03:00:00Z') });
    expect(r).toEqual({ status: 'ok', upserted: 2 });
    expect(seen[0]).toMatchObject({ start_date: '2026-10-11', end_date: '2026-10-14', date_type: 'order_date', offset: 0 });
    await syncCafe24(db, { client, now: () => new Date('2026-10-14T03:30:00Z') });
    expect(await db.select().from(cafe24Orders)).toHaveLength(2);
    const state = await getCafe24SyncState(db);
    expect(state?.lastError).toBeNull();
    expect(state?.lockedUntil).toBeNull();
  });

  it('records errors and releases the lock', async () => {
    const client: Cafe24Client = {
      async get() {
        throw new Error('cafe24 401');
      },
    };
    expect(await syncCafe24(db, { client })).toEqual({ status: 'error', error: 'cafe24 401' });
    expect((await getCafe24SyncState(db))?.lockedUntil).toBeNull();
  });
});

describe('supplement on the dashboard', () => {
  it('adds only Kakao/Naver Pay and auto-payment orders the tracker missed', async () => {
    const db = await createTestDb();
    await seedFixture(db);
    // A1 (31,500) was tracked; make it a Kakao Pay order in Cafe24 too — must not double count.
    const row = (id: string, at: string, amount: number, easypay: string | null, subscription = false) => ({
      orderId: id, orderDate: kst(at), paymentAmount: String(amount), paid: true, easypay, subscription,
    });
    await db.insert(cafe24Orders).values([
      row('A1', '2026-10-14T10:04:00', 31500, 'kakaopay'),
      row('K1', '2026-10-14T11:00:00', 20000, 'kakaopay'),
      row('N1', '2026-10-13T23:30:00', 15000, 'naverpay'),
      row('C1', '2026-10-14T12:00:00', 99000, null), // card order the tracker missed: not added
      row('S1', '2026-10-14T04:00:00', 12000, null, true), // card auto-payment: added as 자동결제
      row('S2', '2026-10-14T04:10:00', 8000, 'kakaopay', true), // auto-payment via Kakao Pay: counted once, as 자동결제
    ]);
    const range = resolveRange({ from: '2026-10-13', to: '2026-10-14' }, NOW);
    const d = await getDashboard(db, range, range.prev, 'last', 'cafe24');
    expect(d.supplement).toEqual({ easypay: { orders: 2, revenue: 35000 }, subscription: { orders: 2, revenue: 20000 } });
    expect(d.kpis).toMatchObject({ orders: 6, revenue: 96500, conversionRate: 0.5 });
    expect(d.daily.map((p) => [p.date, p.orders, p.revenue])).toEqual([
      ['2026-10-13', 2, 25000],
      ['2026-10-14', 4, 71500],
    ]);
    // Once the tracker records K1, it is no longer supplemented.
    await db.insert(events).values({ eventType: 'purchase', receivedAt: kst('2026-10-14T11:00:00'), visitorId: 'v9', sessionId: 's9', props: { order_id: 'K1', revenue: 20000 } });
    const d2 = await getDashboard(db, range, range.prev, 'last', 'cafe24');
    expect(d2.supplement.easypay).toEqual({ orders: 1, revenue: 15000 });
    expect(d2.kpis.revenue).toBe(96500);
  });
});
