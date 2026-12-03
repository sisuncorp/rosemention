import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { smartstoreProductOrders } from '@/db/schema';
import { createNaverClient, signSecret, type NaverClient } from './client';
import { mapProductOrder } from './map';
import { backfillSmartstore, getSmartstoreSyncState, syncSmartstore, toKstIso } from './sync';

const SALT = bcrypt.genSaltSync(4);

/** Shape of a real product-orders/query element, with personal data replaced by placeholders. */
function detail(id: string, orderId: string, over: Record<string, unknown> = {}) {
  return {
    order: {
      orderId,
      orderDate: '2026-10-22T15:10:34.180+09:00',
      paymentDate: '2026-10-22T15:10:46.716+09:00',
      ordererId: 'buyer-id',
      ordererName: '홍길동',
      ordererTel: '010-0000-0000',
      generalPaymentAmount: 33500,
    },
    productOrder: {
      productOrderId: id,
      productOrderStatus: 'PAYED',
      productId: '1234',
      productName: '참든 야채수',
      quantity: 1,
      initialQuantity: 1,
      initialPaymentAmount: 30500,
      remainPaymentAmount: 30500,
      deliveryFeeAmount: 3000,
      deliveryDiscountAmount: 0,
      packageNumber: 'PKG1',
      inflowPath: '네이버페이>결제',
      inflowPathAdd: 'null',
      shippingAddress: { name: '홍길동', tel1: '010-0000-0000', baseAddress: '서울' },
      ...over,
    },
  };
}

describe('signSecret', () => {
  it('is base64(bcrypt(id_timestamp, secret))', () => {
    const sign = signSecret('app', SALT, 1700000000000);
    const hashed = Buffer.from(sign, 'base64').toString();
    expect(bcrypt.compareSync('app_1700000000000', hashed)).toBe(true);
  });
});

describe('mapProductOrder', () => {
  it('keeps amounts and drops personal data', () => {
    const row = mapProductOrder(detail('P1', 'O1', { deliveryDiscountAmount: 3000 }))!;
    expect(row).toMatchObject({
      productOrderId: 'P1',
      orderId: 'O1',
      status: 'PAYED',
      paymentAmount: '30500',
      deliveryFee: '0',
      packageNumber: 'PKG1',
      inflowPath: '네이버페이>결제',
    });
    expect(row.paymentDate?.toISOString()).toBe('2026-10-22T06:10:46.716Z');
    const json = JSON.stringify(row);
    expect(json).not.toContain('홍길동');
    expect(json).not.toContain('010-0000-0000');
    expect(json).not.toContain('buyer-id');
  });
  it('rejects rows without ids', () => {
    expect(mapProductOrder({ order: {}, productOrder: {} })).toBeNull();
  });
});

describe('createNaverClient', () => {
  it('re-issues the token on 401 and retries 429', async () => {
    const calls: string[] = [];
    let tokens = 0;
    let apiCalls = 0;
    const client = createNaverClient(
      { clientId: 'app', clientSecret: SALT },
      {
        retryDelayMs: 0,
        fetch: async (url) => {
          calls.push(url);
          if (url.endsWith('/oauth2/token')) return { status: 200, json: async () => ({ access_token: `t${++tokens}` }) };
          apiCalls++;
          if (apiCalls === 1) return { status: 401, json: async () => ({}) };
          if (apiCalls === 2) return { status: 429, json: async () => ({}) };
          return { status: 200, json: async () => ({ data: 'ok' }) };
        },
      },
    );
    await expect(client.get('/v1/x', { a: 1, b: undefined })).resolves.toEqual({ data: 'ok' });
    expect(tokens).toBe(2);
    expect(calls.filter((u) => u.includes('/v1/x?a=1')).length).toBe(3);
  });
  it('throws with code and traceId only', async () => {
    const client = createNaverClient(
      { clientId: 'app', clientSecret: SALT },
      { fetch: async () => ({ status: 403, json: async () => ({ code: 'GW.IP_NOT_ALLOWED', traceId: 'tr1', message: '호출이 허용되지 않은 IP입니다.' }) }) },
    );
    await expect(client.get('/v1/x')).rejects.toThrow('naver 403 GW.IP_NOT_ALLOWED: 호출이 허용되지 않은 IP입니다. (trace tr1)');
  });
});

describe('toKstIso', () => {
  it('formats with a +09:00 offset', () => {
    expect(toKstIso(new Date('2026-10-22T00:00:00Z'))).toBe('2026-10-22T09:00:00.000+09:00');
  });
});

type Call = { method: 'GET' | 'POST'; path: string; arg: unknown };

function fakeClient(handler: (c: Call) => unknown): NaverClient & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async get(path, params) {
      const c = { method: 'GET' as const, path, arg: params };
      calls.push(c);
      return handler(c) as never;
    },
    async post(path, body) {
      const c = { method: 'POST' as const, path, arg: body };
      calls.push(c);
      return handler(c) as never;
    },
  };
}

describe('syncSmartstore', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });
  const NOW = new Date('2026-10-22T12:00:00Z');

  it('splits into 24h windows, follows `more`, upserts and advances the cursor', async () => {
    const client = fakeClient((c) => {
      if (c.path.endsWith('last-changed-statuses')) {
        const p = c.arg as Record<string, string>;
        if (!p.moreSequence && p.lastChangedFrom.startsWith('2026-10-21T20:55'))
          return { data: { lastChangeStatuses: [{ productOrderId: 'P1', lastChangedDate: '2026-10-22T10:00:00.000+09:00' }], more: { moreFrom: '2026-10-22T10:00:00.000+09:00', moreSequence: 's1' } } };
        if (p.moreSequence === 's1') return { data: { lastChangeStatuses: [{ productOrderId: 'P2' }], more: null } };
        return { data: { lastChangeStatuses: [] } };
      }
      const ids = (c.arg as { productOrderIds: string[] }).productOrderIds;
      return { data: ids.map((id) => detail(id, 'O1')) };
    });
    const r = await syncSmartstore(db, { client, now: () => NOW });
    expect(r).toMatchObject({ status: 'ok', upserted: 2, complete: true });
    const rows = await db.select().from(smartstoreProductOrders);
    expect(rows.map((x) => x.productOrderId).sort()).toEqual(['P1', 'P2']);
    const state = await getSmartstoreSyncState(db);
    expect(state?.cursor?.toISOString()).toBe(NOW.toISOString());
    expect(state?.lastError).toBeNull();
    expect(state?.lockedUntil).toBeNull();

    // Second run 2 days later: 24h windows starting 5 minutes before the cursor.
    const later = new Date(NOW.getTime() + 2 * 86_400_000);
    client.calls.length = 0;
    await syncSmartstore(db, { client, now: () => later });
    const froms = client.calls.filter((c) => c.method === 'GET').map((c) => (c.arg as Record<string, string>).lastChangedFrom);
    expect(froms).toEqual(['2026-10-22T20:55:00.000+09:00', '2026-10-23T20:55:00.000+09:00', '2026-10-24T20:55:00.000+09:00']);
  });

  it('keeps the cursor and records the error on failure', async () => {
    const client = fakeClient(() => {
      throw new Error('naver 500');
    });
    const r = await syncSmartstore(db, { client, now: () => NOW });
    expect(r).toEqual({ status: 'error', error: 'naver 500' });
    const state = await getSmartstoreSyncState(db);
    expect(state?.cursor).toBeNull();
    expect(state?.lastError).toBe('naver 500');
    expect(state?.lockedUntil).toBeNull();
  });

  it('skips while another run holds the lock', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = fakeClient(async () => {
      await gate;
      return { data: { lastChangeStatuses: [] } };
    });
    const first = syncSmartstore(db, { client: slow, now: () => NOW });
    await new Promise((r) => setTimeout(r, 20));
    const second = await syncSmartstore(db, { client: slow, now: () => NOW });
    expect(second).toEqual({ status: 'skipped', reason: 'locked' });
    release();
    expect((await first).status).toBe('ok');
  });

  it('stops before a new window once the deadline passes', async () => {
    const client = fakeClient(() => ({ data: { lastChangeStatuses: [] } }));
    const r = await syncSmartstore(db, { client, now: () => NOW, deadline: Date.now() - 1 });
    expect(r).toMatchObject({ status: 'ok', complete: false });
    expect(client.calls).toHaveLength(0);
  });

  it('skips when not configured', async () => {
    const saved = [process.env.NAVER_ID, process.env.NAVER_SECRET];
    delete process.env.NAVER_ID;
    delete process.env.NAVER_SECRET;
    try {
      expect(await syncSmartstore(db)).toEqual({ status: 'skipped', reason: 'not_configured' });
    } finally {
      if (saved[0] !== undefined) process.env.NAVER_ID = saved[0];
      if (saved[1] !== undefined) process.env.NAVER_SECRET = saved[1];
    }
  });
});

describe('backfillSmartstore', () => {
  it('queries each KST day with pagination and is idempotent', async () => {
    const db = await createTestDb();
    const client = fakeClient((c) => {
      const p = c.arg as Record<string, string | number>;
      if (p.from === '2026-10-21T00:00:00.000+09:00' && p.page === 1)
        return { data: { contents: [{ content: detail('P1', 'O1') }], pagination: { hasNext: true } } };
      if (p.from === '2026-10-21T00:00:00.000+09:00' && p.page === 2)
        return { data: { contents: [{ content: detail('P2', 'O2') }], pagination: { hasNext: false } } };
      return { data: { contents: [], pagination: { hasNext: false } } };
    });
    expect(await backfillSmartstore(db, client, '2026-10-21', '2026-10-22')).toBe(2);
    expect(client.calls.map((c) => (c.arg as Record<string, string>).to)).toContain('2026-10-21T23:59:59.999+09:00');
    await backfillSmartstore(db, client, '2026-10-21', '2026-10-21');
    expect(await db.select().from(smartstoreProductOrders)).toHaveLength(2);
  });
});
