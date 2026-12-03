import crypto from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { coupangOrderItems } from '@/db/schema';
import { getChartData } from '@/lib/charts/data';
import { getCoupangDaily, getDailySeries } from '@/lib/queries/dashboard';
import { authorization, createCoupangClient, isCoupangIpError, sign, signedDate, type CoupangClient } from './client';
import { mapOrderSheet } from './map';
import { backfillCoupang, getCoupangSyncState, syncCoupang, syncCoupangDay } from './sync';

const PATH = '/v2/providers/openapi/apis/api/v4/vendors/A00000001/ordersheets';

function sheet(box: number, orderId: number, orderedAt: string, items: Array<Record<string, unknown>>, over: Record<string, unknown> = {}) {
  return {
    shipmentBoxId: box,
    orderId,
    orderedAt,
    paidAt: orderedAt,
    status: 'ACCEPT',
    shippingPrice: 3000,
    remotePrice: 0,
    orderer: { name: '홍길동', safeNumber: '0500-0000' },
    receiver: { name: '김철수', addr1: '서울', postCode: '00000' },
    orderItems: items,
    ...over,
  };
}
const item = (id: number, over: Record<string, unknown> = {}) => ({
  vendorItemId: id,
  vendorItemName: `옵션${id}`,
  sellerProductId: 777,
  sellerProductName: '참든 야채수',
  shippingCount: 1,
  salesPrice: 12000,
  orderPrice: 12000,
  discountPrice: 2000,
  canceled: false,
  ...over,
});

describe('signing', () => {
  it('formats the signed date as yyMMddTHHmmssZ (UTC)', () => {
    expect(signedDate(new Date('2026-11-03T01:02:03.456Z'))).toBe('261103T010203Z');
  });
  it('signs date+METHOD+path+query with HMAC-SHA256 hex (fixed vector)', () => {
    const q = 'createdAtFrom=2026-11-01&createdAtTo=2026-11-02&status=ACCEPT&maxPerPage=50';
    const expected = crypto.createHmac('sha256', 'secret').update(`261103T010203Z` + 'GET' + PATH + q).digest('hex');
    expect(sign('secret', '261103T010203Z', 'GET', PATH, q)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(authorization({ accessKey: 'ak', secretKey: 'secret', vendorId: 'A00000001' }, '261103T010203Z', 'GET', PATH, q)).toBe(
      `CEA algorithm=HmacSHA256, access-key=ak, signed-date=261103T010203Z, signature=${expected}`,
    );
  });
});

describe('createCoupangClient', () => {
  const creds = { accessKey: 'ak', secretKey: 'secret', vendorId: 'A00000001' };
  it('sends the signed headers and query', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const client = createCoupangClient(creds, {
      now: () => new Date('2026-11-03T01:02:03Z'),
      fetch: async (url, init) => {
        calls.push({ url, headers: init.headers! });
        return { status: 200, text: async () => '{"data":[]}' };
      },
    });
    await client.get(PATH, { status: 'ACCEPT', x: undefined });
    expect(calls[0].url).toBe(`https://api-gateway.coupang.com${PATH}?status=ACCEPT`);
    expect(calls[0].headers['X-Requested-By']).toBe('A00000001');
    expect(calls[0].headers['Content-Type']).toBe('application/json;charset=UTF-8');
    expect(calls[0].headers.Authorization).toContain('signed-date=261103T010203Z');
    expect(calls[0].headers.Authorization).toContain(`signature=${sign('secret', '261103T010203Z', 'GET', PATH, 'status=ACCEPT')}`);
  });
  it('surfaces the 403 IP rejection clearly and retries 5xx', async () => {
    const ipClient = createCoupangClient(creds, {
      fetch: async () => ({ status: 403, text: async () => '{"code":403,"message":"Your ip address 1.2.3.4 is not allowed"}' }),
    });
    const err = await ipClient.get(PATH).catch((e: Error) => e);
    expect((err as Error).message).toBe('coupang 403: Your ip address 1.2.3.4 is not allowed');
    expect(isCoupangIpError((err as Error).message)).toBe(true);
    expect(isCoupangIpError('coupang 500: boom')).toBe(false);

    let n = 0;
    const retry = createCoupangClient(creds, {
      retryDelayMs: 0,
      fetch: async () => (++n < 3 ? { status: 503, text: async () => '' } : { status: 200, text: async () => '{"ok":1}' }),
    });
    await expect(retry.get(PATH)).resolves.toEqual({ ok: 1 });
    expect(n).toBe(3);
  });
});

describe('mapOrderSheet', () => {
  it('computes revenue, parses KST and keeps shipping on the first item only', () => {
    const rows = mapOrderSheet(
      sheet(10, 20, '2026-11-02T13:05:22', [item(1), item(2, { orderPrice: '9000', discountPrice: '500', shippingCount: '2' }), item(3, { canceled: true })]),
    );
    expect(rows.map((r) => [r.id, r.revenue, r.shippingPrice, r.quantity, r.canceled])).toEqual([
      ['10:1', '10000', '3000', 1, false],
      ['10:2', '8500', '0', 2, false],
      ['10:3', '0', '0', 1, true],
    ]);
    expect(rows[0].orderedAt?.toISOString()).toBe('2026-11-02T04:05:22.000Z');
    expect(rows[0]).toMatchObject({ orderId: '20', shipmentBoxId: '10', sellerProductId: '777', productName: '참든 야채수', status: 'ACCEPT' });
  });
  it('floors revenue at 0, tolerates missing fields and drops personal data', () => {
    const [r] = mapOrderSheet(sheet(1, 2, '2026-11-02T00:00:00', [{ vendorItemId: 5, orderPrice: 100, discountPrice: 300 }], { shippingPrice: undefined }));
    expect(r).toMatchObject({ revenue: '0', shippingPrice: '0', quantity: 0, productName: null });
    const json = JSON.stringify(mapOrderSheet(sheet(1, 2, '2026-11-02T00:00:00', [item(1)])));
    expect(json).not.toContain('홍길동');
    expect(json).not.toContain('0500-0000');
    expect(mapOrderSheet(null)).toEqual([]);
    expect(mapOrderSheet({ orderItems: [item(1)] })).toEqual([]);
  });
});

type Call = { path: string; params: Record<string, string | number | undefined> };
/** data[status] = pages of sheets; nextToken = "p<index>" while more pages follow. */
function fakeClient(data: Record<string, Array<unknown[]>>, byDay = false): CoupangClient & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    vendorId: 'A00000001',
    calls,
    async get(path, params = {}) {
      calls.push({ path, params });
      const pages = data[String(params.status)] ?? [];
      const idx = params.nextToken ? Number(String(params.nextToken).slice(1)) : 0;
      void byDay;
      return { code: 200, message: 'OK', data: pages[idx] ?? [], nextToken: idx + 1 < pages.length ? `p${idx + 1}` : '' } as never;
    },
  };
}

describe('syncCoupangDay', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('queries every status, follows nextToken and upserts', async () => {
    const client = fakeClient({
      ACCEPT: [[sheet(1, 100, '2026-11-02T10:00:00', [item(1), item(2)])], [sheet(2, 101, '2026-11-02T11:00:00', [item(3)])]],
      FINAL_DELIVERY: [[sheet(3, 102, '2026-11-02T12:00:00', [item(4)], { status: 'FINAL_DELIVERY' })]],
    });
    expect(await syncCoupangDay(db, client, '2026-11-02')).toBe(4);
    expect(client.calls.map((c) => c.params.status)).toEqual(['ACCEPT', 'ACCEPT', 'INSTRUCT', 'DEPARTURE', 'DELIVERING', 'FINAL_DELIVERY', 'NONE_TRACKING']);
    expect(client.calls[0]).toEqual({ path: PATH, params: expect.objectContaining({ createdAtFrom: '2026-11-02', createdAtTo: '2026-11-03', maxPerPage: 50, nextToken: undefined }) });
    expect(client.calls[1].params.nextToken).toBe('p1');
    expect(await db.select().from(coupangOrderItems)).toHaveLength(4);
  });

  it('ignores sheets of other days returned by the wider API range', async () => {
    const client = fakeClient({ ACCEPT: [[sheet(1, 1, '2026-11-02T10:00:00', [item(1)]), sheet(2, 2, '2026-11-03T00:30:00', [item(2)])]] });
    expect(await syncCoupangDay(db, client, '2026-11-02')).toBe(1);
    expect((await db.select().from(coupangOrderItems)).map((r) => r.id)).toEqual(['1:1']);
  });

  it('marks unseen rows of that KST day as MISSING and revives them when seen again', async () => {
    const a = sheet(1, 100, '2026-11-02T10:00:00', [item(1)]);
    const b = sheet(2, 101, '2026-11-02T23:30:00', [item(2)]); // KST 23:30 = 14:30Z, same KST day
    const other = sheet(9, 109, '2026-11-01T10:00:00', [item(9)]);
    await syncCoupangDay(db, fakeClient({ ACCEPT: [[a, b]] }), '2026-11-02');
    await syncCoupangDay(db, fakeClient({ ACCEPT: [[other]] }), '2026-11-01');
    await syncCoupangDay(db, fakeClient({ ACCEPT: [[a]] }), '2026-11-02');
    const status = async () => Object.fromEntries((await db.select().from(coupangOrderItems)).map((r) => [r.id, r.status]));
    expect(await status()).toEqual({ '1:1': 'ACCEPT', '2:2': 'MISSING', '9:9': 'ACCEPT' });
    await syncCoupangDay(db, fakeClient({ ACCEPT: [[a, b]] }), '2026-11-02');
    expect((await status())['2:2']).toBe('ACCEPT');
    await syncCoupangDay(db, fakeClient({}), '2026-11-02'); // nothing seen: everything that day is MISSING
    expect(await status()).toEqual({ '1:1': 'MISSING', '2:2': 'MISSING', '9:9': 'ACCEPT' });
  });

  it('backfills a date range day by day', async () => {
    const client = fakeClient({ ACCEPT: [[sheet(1, 1, '2026-11-01T10:00:00', [item(1)]), sheet(2, 2, '2026-11-02T10:00:00', [item(2)])]] });
    const seen: string[] = [];
    expect(await backfillCoupang(db, client, '2026-11-01', '2026-11-02', (d, n) => seen.push(`${d}:${n}`))).toBe(2);
    expect(seen).toEqual(['2026-11-01:1', '2026-11-02:1']);
  });
});

describe('syncCoupang (incremental)', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });
  const NOW = new Date('2026-11-03T03:00:00Z'); // KST 11-03 12:00

  it('re-pulls the last 7 days through today and stores the cursor', async () => {
    const client = fakeClient({ ACCEPT: [[sheet(1, 1, '2026-11-03T09:00:00', [item(1)])]] });
    const r = await syncCoupang(db, { client, now: () => NOW });
    expect(r).toMatchObject({ status: 'ok', days: 8, items: 1, cursor: '2026-11-03' });
    expect(new Set(client.calls.map((c) => c.params.createdAtFrom))).toEqual(
      new Set(['2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03']),
    );
    const st = await getCoupangSyncState(db);
    expect(st?.cursor?.toISOString()).toBe('2026-11-02T15:00:00.000Z');
    expect(st?.lastSuccessAt).toEqual(NOW);
    expect(st?.lastError).toBeNull();

    const next = fakeClient({});
    await syncCoupang(db, { client: next, now: () => new Date('2026-11-05T03:00:00Z') });
    expect(next.calls[0].params.createdAtFrom).toBe('2026-10-27'); // cursor 11-03 minus 7 days
  });

  it('records the error and releases the lock', async () => {
    const client: CoupangClient = {
      vendorId: 'A00000001',
      get: async () => {
        throw new Error('coupang 403: Your ip address 1.2.3.4 is not allowed');
      },
    };
    const r = await syncCoupang(db, { client, now: () => NOW });
    expect(r).toEqual({ status: 'error', error: 'coupang 403: Your ip address 1.2.3.4 is not allowed' });
    const st = await getCoupangSyncState(db);
    expect(st?.lastError).toContain('not allowed');
    expect(st?.lockedUntil).toBeNull();
  });
});

describe('revenue queries', () => {
  it('counts item revenue + shipping once per box, skips canceled items and MISSING rows', async () => {
    const db = await createTestDb();
    const client = fakeClient({
      ACCEPT: [
        [
          sheet(1, 100, '2026-11-02T10:00:00', [item(1), item(2)]), // 10000 + 10000 + 3000 shipping
          sheet(2, 100, '2026-11-02T10:00:00', [item(3)]), // same order, 2nd box: 10000 + 3000
          sheet(3, 101, '2026-11-02T11:00:00', [item(4, { canceled: true, shippingCount: 5 })]), // 0 + 3000
          sheet(4, 102, '2026-11-02T12:00:00', [item(5)]), // later vanishes
        ],
      ],
    });
    await syncCoupangDay(db, client, '2026-11-02');
    await syncCoupangDay(db, fakeClient({ ACCEPT: [[sheet(1, 100, '2026-11-02T10:00:00', [item(1), item(2)]), sheet(2, 100, '2026-11-02T10:00:00', [item(3)]), sheet(3, 101, '2026-11-02T11:00:00', [item(4, { canceled: true, shippingCount: 5 })])]] }), '2026-11-02');
    const range = { from: '2026-11-01', to: '2026-11-03' };
    expect(await getCoupangDaily(db, range)).toEqual(new Map([['2026-11-02', { orders: 2, revenue: 39000 }]]));
    const series = await getDailySeries(db, range, 'coupang');
    expect(series.map((p) => [p.date, p.orders, p.revenue, p.coupangRevenue, p.cafe24Revenue])).toEqual([
      ['2026-11-01', 0, 0, 0, 0],
      ['2026-11-02', 2, 39000, 39000, 0],
      ['2026-11-03', 0, 0, 0, 0],
    ]);
    expect((await getDailySeries(db, range, 'all'))[1]).toMatchObject({ orders: 2, revenue: 39000, coupangRevenue: 39000 });
    expect((await getDailySeries(db, range, 'smartstore'))[1]).toMatchObject({ orders: 0, coupangRevenue: 0 });
    const c = await getChartData(db, range, ['coupang.sales', 'coupang.quantity', 'coupang.buyers']);
    expect(c.series['coupang.sales']).toEqual([0, 39000, 0]);
    expect(c.series['coupang.quantity']).toEqual([0, 3, 0]);
    expect(c.series['coupang.buyers']).toEqual([0, 2, 0]);
  });
});
