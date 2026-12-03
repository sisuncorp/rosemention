import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { smartstoreProductOrders } from '@/db/schema';
import { getDashboard, getChannels, pctChange } from './dashboard';
import { resolveRange } from './range';
import { NOW, kst, seedFixture } from './test-fixture';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixture(db);
});

const range = resolveRange({ from: '2026-10-13', to: '2026-10-14' }, NOW);

describe('range', () => {
  it('resolves presets and previous period', () => {
    const r = resolveRange({ range: '7d' }, NOW);
    expect(r).toMatchObject({ key: '7d', from: '2026-10-08', to: '2026-10-14', days: 7 });
    expect(r.prev).toEqual({ from: '2026-10-01', to: '2026-10-07' });
    expect(resolveRange({ range: 'today' }, NOW)).toMatchObject({ from: '2026-10-14', to: '2026-10-14', days: 1 });
    expect(resolveRange({ range: 'bogus' }, NOW).key).toBe('7d');
  });
  it('clamps custom ranges to 90 days and swaps reversed', () => {
    expect(resolveRange({ from: '2026-01-01', to: '2026-10-14' }, NOW).days).toBe(90);
    expect(resolveRange({ from: '2026-10-14', to: '2026-10-13' }, NOW).from).toBe('2026-10-13');
  });
});

describe('dashboard', () => {
  it('computes KPIs and previous period', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    expect(range.prev).toEqual({ from: '2026-10-11', to: '2026-10-12' });
    expect(d.kpis).toMatchObject({ visitors: 3, sessions: 4, pageviews: 4, orders: 2, revenue: 41500, purchaseSessions: 2, conversionRate: 0.5 });
    expect(d.prevKpis).toMatchObject({ visitors: 1, sessions: 1, orders: 1, revenue: 20000, conversionRate: 1 });
    expect(pctChange(d.kpis.revenue, d.prevKpis.revenue)).toBeCloseTo(1.075);
    expect(pctChange(5, 0)).toBeNull();
  });

  it('fills the daily series by KST day', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    expect(d.daily).toEqual([
      { date: '2026-10-13', orders: 1, revenue: 10000, cafe24Revenue: 10000, smartstoreRevenue: 0, coupangRevenue: 0 },
      { date: '2026-10-14', orders: 1, revenue: 31500, cafe24Revenue: 31500, smartstoreRevenue: 0, coupangRevenue: 0 },
    ]);
  });

  it('builds the funnel from distinct sessions', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    expect(d.funnel.map((f) => f.sessions)).toEqual([3, 2, 2, 2]);
    expect(d.funnel[0].stepRate).toBeNull();
    expect(d.funnel[1].stepRate).toBeCloseTo(2 / 3);
    expect(d.funnel[2].dropOff).toBe(0);
  });

  it('attributes channels by last touch vs first touch', async () => {
    const last = await getChannels(db, range, 'last');
    expect(last.map((c) => [c.channel, c.sessions, c.orders, c.revenue])).toEqual([
      ['Naver 검색', 2, 1, 31500],
      ['Direct', 1, 1, 10000],
      ['Instagram(인앱)', 1, 0, 0],
    ]);
    expect(last[0].conversionRate).toBe(0.5);
    const first = await getChannels(db, range, 'first');
    expect(first.map((c) => [c.channel, c.sessions, c.orders, c.revenue])).toEqual([
      ['Naver 검색', 2, 2, 41500],
      ['Instagram(인앱)', 2, 0, 0],
    ]);
  });

  it('computes in-app share, products, devices, regions', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    expect(d.inapp).toEqual([
      { inapp: null, sessions: 3 },
      { inapp: 'Instagram', sessions: 1 },
    ]);
    expect(d.products[0]).toMatchObject({ name: '참든 숨쉬는 유기농 야채수', views: 3, addToCarts: 2, orders: 2, revenue: 63000 });
    expect(d.products[0].cafe24?.names).toEqual(['참든 숨쉬는 유기농 야채수']);
    expect(d.products[0].smartstore).toBeNull();
    expect(d.devices.find((x) => x.device === 'desktop')?.sessions).toBe(1);
    expect(d.regions.find((x) => x.region === '서울')?.sessions).toBe(1);
  });
});

describe('smartstore sales', () => {
  let sdb: Db;
  beforeAll(async () => {
    sdb = await createTestDb();
    await seedFixture(sdb);
    const po = (id: string, orderId: string, at: string, amount: number, fee: number, pkg: string | null, status = 'PAYED') => ({
      productOrderId: id, orderId, paymentDate: kst(at), status, paymentAmount: String(amount), deliveryFee: String(fee), packageNumber: pkg,
      productName: id === 'P1' ? '참든 숨쉬는 유기농 야채수 150ml 30포, 3개' : id === 'P2' ? '유기농 CCA 주스 3포' : '역대급할인_키즈',
    });
    await sdb.insert(smartstoreProductOrders).values([
      // bundle: the 3000 delivery fee repeats on both lines but is paid once
      po('P1', 'O1', '2026-10-14T10:00:00', 30500, 3000, 'K1'),
      po('P2', 'O1', '2026-10-14T10:00:00', 2500, 3000, 'K1'),
      // cancelled orders still count (same basis as Cafe24 revenue); 23:59 KST stays on 10-13
      po('P3', 'O2', '2026-10-13T23:59:00', 20000, 0, null, 'CANCELED'),
      po('P4', 'O3', '2026-10-12T12:00:00', 5000, 0, 'K3'),
      po('P5', 'O4', '2026-10-15T00:00:00', 99999, 0, 'K4'),
    ]);
  });

  it('counts each delivery package once and splits by KST payment day', async () => {
    const d = await getDashboard(sdb, range, range.prev, 'last', 'smartstore');
    expect(d.sales.smartstore).toEqual({ orders: 2, revenue: 56000 });
    expect(d.kpis).toMatchObject({ orders: 2, revenue: 56000, sessions: 4 });
    expect(d.prevKpis).toMatchObject({ orders: 1, revenue: 5000 });
    expect(d.daily.map((p) => [p.date, p.orders, p.revenue, p.cafe24Revenue, p.smartstoreRevenue])).toEqual([
      ['2026-10-13', 1, 20000, 0, 20000],
      ['2026-10-14', 1, 36000, 0, 36000],
    ]);
  });

  // TODO(장미맨숀): 참든 상품 목록 기준 테스트. catalog.ts PAIRS를 채운 뒤 장미맨숀 상품으로 다시 쓴다.
  it.skip('merges the same product across stores in the top products', async () => {
    const all = await getDashboard(sdb, range, range.prev, 'last', 'all');
    const p = all.products.find((x) => x.name === '참든 숨쉬는 유기농 야채수')!;
    expect(p).toMatchObject({ views: 3, addToCarts: 2, orders: 3, revenue: 63000 + 30500 });
    expect(p.cafe24).toMatchObject({ orders: 2, revenue: 63000 });
    expect(p.smartstore).toMatchObject({ orders: 1, revenue: 30500, names: ['참든 숨쉬는 유기농 야채수 150ml 30포, 3개'] });
    expect(all.products.find((x) => x.name === '참든 유기농 CCA 주스')?.smartstore?.revenue).toBe(2500);
    const ssOnly = await getDashboard(sdb, range, range.prev, 'last', 'smartstore');
    expect(ssOnly.products.every((x) => x.cafe24 === null)).toBe(true);
  });

  it('sums both stores for "all" and keeps Cafe24-only when selected', async () => {
    const all = await getDashboard(sdb, range, range.prev, 'last', 'all');
    expect(all.kpis).toMatchObject({ orders: 4, revenue: 97500, conversionRate: 0.5 });
    expect(all.sales.cafe24).toEqual({ orders: 2, revenue: 41500 });
    expect(all.daily[1]).toEqual({ date: '2026-10-14', orders: 2, revenue: 67500, cafe24Revenue: 31500, smartstoreRevenue: 36000, coupangRevenue: 0 });
    const cafe = await getDashboard(sdb, range, range.prev, 'last', 'cafe24');
    expect(cafe.kpis).toMatchObject({ orders: 2, revenue: 41500 });
    expect(cafe.daily[1].smartstoreRevenue).toBe(0);
  });
});

describe('smartstore vendor split', () => {
  let vdb: Db;
  beforeAll(async () => {
    vdb = await createTestDb();
    await seedFixture(vdb);
    const po = (id: string, orderId: string, at: string, amount: number, fee: number, pkg: string | null, name: string, inflow: string | null = null) => ({
      productOrderId: id, orderId, paymentDate: kst(at), status: 'PAYED', paymentAmount: String(amount), deliveryFee: String(fee),
      packageNumber: pkg, productName: name, productId: `pid-${id}`, productClass: '단일상품', inflowPath: inflow,
    });
    await vdb.insert(smartstoreProductOrders).values([
      po('N1', 'A1', '2026-10-13T10:00:00', 30000, 3000, 'K1', '참든 유기농 야채수'),
      po('N2', 'A2', '2026-10-14T10:00:00', 20000, 0, null, '[정기구독] 참든 야채수'),
      po('V1', 'B1', '2026-10-13T11:00:00', 12000, 3000, 'K2', '[마이드림x참든] 참든 유기농 야채수 특가'),
      po('V2', 'B2', '2026-10-14T11:00:00', 8000, 0, null, '참든 야채수', '쇼핑커넥트'),
    ]);
  });
  const vendorRevenue = 12000 + 3000 + 8000;

  it('splits total / excluding vendor / vendor', async () => {
    const inc = await getDashboard(vdb, range, range.prev, 'last', 'smartstore', 'include');
    expect(inc.ssSplit.total).toEqual({ orders: 4, revenue: 30000 + 3000 + 20000 + vendorRevenue });
    expect(inc.ssSplit.excl).toEqual({ orders: 2, revenue: 53000 });
    expect(inc.ssSplit.vendor).toEqual({ orders: 2, revenue: vendorRevenue });
    expect(inc.kpis).toMatchObject({ orders: 4, revenue: 76000 });
    const exc = await getDashboard(vdb, range, range.prev, 'last', 'smartstore', 'exclude');
    expect(exc.ssSplit).toEqual(inc.ssSplit);
    expect(exc.kpis).toMatchObject({ orders: 2, revenue: 53000 });
    expect(exc.sales.smartstore).toEqual({ orders: 2, revenue: 53000 });
  });

  it('daily series sums match KPIs in both modes, for smartstore and all', async () => {
    for (const store of ['smartstore', 'all'] as const) {
      for (const mode of ['include', 'exclude'] as const) {
        const d = await getDashboard(vdb, range, range.prev, 'last', store, mode);
        expect(d.daily.reduce((a, p) => a + p.revenue, 0)).toBe(d.kpis.revenue);
        expect(d.daily.reduce((a, p) => a + p.orders, 0)).toBe(d.kpis.orders);
        expect(d.daily.reduce((a, p) => a + p.smartstoreRevenue, 0)).toBe(d.sales.smartstore.revenue);
      }
    }
    const exc = await getDashboard(vdb, range, range.prev, 'last', 'smartstore', 'exclude');
    expect(exc.daily.map((p) => [p.date, p.revenue])).toEqual([['2026-10-13', 33000], ['2026-10-14', 20000]]);
  });

  it('all: 전체 minus vendor equals exclude total; cafe24 unaffected', async () => {
    const inc = await getDashboard(vdb, range, range.prev, 'last', 'all', 'include');
    const exc = await getDashboard(vdb, range, range.prev, 'last', 'all', 'exclude');
    expect(inc.kpis.revenue - exc.kpis.revenue).toBe(vendorRevenue);
    expect(exc.sales.cafe24).toEqual(inc.sales.cafe24);
  });

  it('removes vendor orders from the product TOP list', async () => {
    const inc = await getDashboard(vdb, range, range.prev, 'last', 'smartstore', 'include');
    const exc = await getDashboard(vdb, range, range.prev, 'last', 'smartstore', 'exclude');
    const sum = (d: typeof inc) => d.products.reduce((a, p) => a + (p.smartstore?.revenue ?? 0), 0);
    expect(sum(inc)).toBe(30000 + 20000 + 12000 + 8000);
    expect(sum(exc)).toBe(50000);
  });
});

describe('vendor breakdown', () => {
  let bdb: Db;
  beforeAll(async () => {
    bdb = await createTestDb();
    await seedFixture(bdb);
    const po = (id: string, orderId: string, at: string, amount: number, fee: number, pkg: string | null, name: string, inflow: string | null, qty = 1) => ({
      productOrderId: id, orderId, paymentDate: kst(at), status: 'PAYED', paymentAmount: String(amount), deliveryFee: String(fee), quantity: qty,
      packageNumber: pkg, productName: name, productId: `pid-${id}`, productClass: '단일상품', inflowPath: inflow,
    });
    await bdb.insert(smartstoreProductOrders).values([
      po('N1', 'A1', '2026-10-13T10:00:00', 30000, 3000, 'K1', '참든 유기농 야채수', '검색>쇼핑검색', 2),
      po('N2', 'A2', '2026-10-14T10:00:00', 20000, 0, null, '참든 유기농 야채수', null),
      po('V1', 'B1', '2026-10-13T11:00:00', 12000, 3000, 'K2', '[마이드림x참든] 참든 특가', '검색>쇼핑검색'),
      po('V2', 'B2', '2026-10-14T11:00:00', 8000, 0, null, '참든 야채수', '쇼핑커넥트'),
      po('V3', 'B3', '2026-10-14T12:00:00', 5000, 2500, 'K3', '[마이드림x참든] 참든 특가', '쇼핑커넥트'),
    ]);
  });

  it('reconciles with the dashboard KPI and explains each group', async () => {
    const { getVendorBreakdown } = await import('./vendor-breakdown');
    const b = await getVendorBreakdown(bdb, range);
    const inc = await getDashboard(bdb, range, range.prev, 'last', 'smartstore', 'include');
    const exc = await getDashboard(bdb, range, range.prev, 'last', 'smartstore', 'exclude');
    expect(b.totals.all.revenue).toBe(inc.kpis.revenue);
    expect(b.totals.all.orders).toBe(inc.kpis.orders);
    expect(b.totals.nonVendor.revenue).toBe(exc.kpis.revenue);
    expect(b.totals.vendor.revenue).toBe(inc.ssSplit.vendor.revenue);
    expect(b.totals.vendor.revenue + b.totals.nonVendor.revenue).toBe(b.totals.all.revenue);
    for (const t of [b.totals.vendor, b.totals.nonVendor, b.totals.all]) expect(t.productRevenue + t.deliveryFee).toBe(t.revenue);
    expect(b.totals.all.deliveryFee).toBe(3000 + 3000 + 2500);

    expect(b.vendor.map((r) => [r.productName, r.reason, r.orders, r.revenue])).toEqual([
      ['[마이드림x참든] 참든 특가', '협업상품', 1, 12000],
      ['참든 야채수', '쇼핑커넥트', 1, 8000],
      ['[마이드림x참든] 참든 특가', '협업상품+쇼핑커넥트', 1, 5000],
    ]);
    expect(b.nonVendor).toHaveLength(1);
    expect(b.nonVendor[0]).toMatchObject({ reason: null, orders: 2, quantity: 3, revenue: 50000 });
    expect(b.nonVendor[0].inflows).toEqual([{ path: '검색>쇼핑검색', orders: 1 }, { path: '미확인', orders: 1 }]);
  });
});
