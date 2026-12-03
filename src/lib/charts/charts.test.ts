import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { cafe24Orders, naverAdDaily, naverDisplayAdDaily, smartstoreProductOrders } from '@/db/schema';
import { getAdsDashboard } from '@/lib/queries/ads';
import { createView, deleteView, listViews } from '@/lib/queries/chart-views';
import { getDashboard } from '@/lib/queries/dashboard';
import { getDisplayAds } from '@/lib/queries/display-ads';
import { resolveRange } from '@/lib/queries/range';
import { NOW, kst, seedFixture } from '@/lib/queries/test-fixture';
import { getChartData } from './data';
import { DEFAULT_METRIC_IDS, METRICS, MAX_SERIES, computeSeries, findOverlaps, getMetric, isAdditive, parseMetricIds, ratio, topWithOther } from './metrics';
import { computeWeeklySeries, weekBuckets, weekStartOf } from './weekly';
import { chartsQuery, isValidRangeParam, parseChartType, rangeToParam, resolveRangeParam } from './url';

describe('registry integrity', () => {
  it('has unique ids and valid units/kinds', () => {
    expect(new Set(METRICS.map((m) => m.id)).size).toBe(METRICS.length);
    for (const m of METRICS) {
      expect(['krw', 'count', 'pct', 'rank']).toContain(m.unit);
      expect(['series', 'distribution']).toContain(m.kind);
      expect(m.definition.length).toBeGreaterThan(5);
      if (!m.enabled) expect(m.disabledReason).toBeTruthy();
    }
  });
  it('gives every enabled metric a fetcher', () => {
    for (const m of METRICS.filter((x) => x.enabled)) {
      if (m.kind === 'series') {
        expect(m.source, m.id).toBeTruthy();
        expect(typeof m.value, m.id).toBe('function');
      } else expect(m.dist, m.id).toBeTruthy();
    }
  });
  it('enables only coupang sales/quantity/buyers and keeps defaults enabled', () => {
    const on = METRICS.filter((m) => m.medium === 'coupang' && m.enabled).map((m) => m.id);
    expect(on).toEqual(['coupang.sales', 'coupang.quantity', 'coupang.buyers']);
    for (const id of ['coupang.sessions', 'coupang.cvr', 'coupang.dist.inflow', 'coupang.dist.region']) expect(getMetric(id)?.enabled).toBe(false);
    for (const id of DEFAULT_METRIC_IDS) expect(getMetric(id)?.enabled).toBe(true);
  });
});

describe('ratio math', () => {
  it('sums then divides, null on zero denominator', () => {
    expect(ratio(1, 0)).toBeNull();
    const cpc = getMetric('ads_display.cpc')!;
    const cpm = getMetric('ads_display.cpm')!;
    const ctr = getMetric('ads_search.ctr')!;
    const raw = new Map([
      ['2026-10-01', { cost: 1000, clicks: 10, impressions: 500 }],
      ['2026-10-02', { cost: 3000, clicks: 0, impressions: 0 }],
    ]);
    expect(computeSeries(cpc, raw, ['2026-10-01', '2026-10-02', '2026-10-03'])).toEqual([100, null, null]);
    expect(computeSeries(cpm, raw, ['2026-10-01', '2026-10-02'])).toEqual([2000, null]);
    expect(computeSeries(ctr, raw, ['2026-10-01', '2026-10-02'])).toEqual([0.02, null]);
  });
  it('zero-fills counts and amounts for missing days', () => {
    const m = getMetric('ads_search.cost')!;
    expect(computeSeries(m, new Map([['2026-10-02', { cost: 7 }]]), ['2026-10-01', '2026-10-02', '2026-10-03'])).toEqual([0, 7, 0]);
  });
  it('top 10 + 기타 with shares', () => {
    const rowsIn = Array.from({ length: 12 }, (_, i) => ({ label: `c${i}`, value: 12 - i }));
    const out = topWithOther(rowsIn);
    expect(out).toHaveLength(11);
    expect(out[10]).toMatchObject({ label: '기타', value: 3 });
    expect(out.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1);
  });
});

describe('URL parsing', () => {
  it('drops unknown, disabled and duplicate ids; defaults when absent', () => {
    expect(parseMetricIds(undefined)).toEqual(DEFAULT_METRIC_IDS);
    expect(parseMetricIds('')).toEqual([]);
    expect(parseMetricIds('cafe24.netSales,nope,coupang.sessions,smartstore.sessions,cafe24.netSales,ads_search.clicks')).toEqual(['cafe24.netSales', 'ads_search.clicks']);
    expect(parseMetricIds('ads_search.purchases,coupang.cvr')).toEqual(['ads_search.purchases']);
  });
  it('caps series at the palette size', () => {
    const many = METRICS.filter((m) => m.enabled && m.kind === 'series').map((m) => m.id);
    expect(parseMetricIds(many.join(','))).toHaveLength(MAX_SERIES);
  });
  it('round-trips range params', () => {
    expect(chartsQuery(['a.b', 'c.d'], '30d')).toBe('m=a.b,c.d&range=30d');
    expect(chartsQuery(['a.b'], '2026-10-01~2026-10-10')).toBe('m=a.b&from=2026-10-01&to=2026-10-10');
    const r = resolveRangeParam('2026-10-01~2026-10-10', NOW);
    expect(rangeToParam(r)).toBe('2026-10-01~2026-10-10');
    expect(isValidRangeParam('7d')).toBe(true);
    expect(isValidRangeParam('2026-13-40~2026-10-10')).toBe(false);
    expect(isValidRangeParam('1y')).toBe(false);
  });
});

describe('numbers match dashboard / ads / vendor queries', () => {
  let db: Db;
  const range = resolveRange({ from: '2026-10-12', to: '2026-10-14' }, NOW);
  beforeAll(async () => {
    db = await createTestDb();
    await seedFixture(db);
    const po = (id: string, order: string, at: string, amount: number, fee: number, pkg: string | null, name: string, inflow: string | null, qty = 1) => ({
      productOrderId: id, orderId: order, paymentDate: kst(at), paymentAmount: String(amount), deliveryFee: String(fee), packageNumber: pkg,
      productName: name, productId: `pid-${id}`, productClass: '단일상품', inflowPath: inflow, quantity: qty,
    });
    await db.insert(smartstoreProductOrders).values([
      po('N1', 'A1', '2026-10-13T10:00:00', 30000, 3000, 'K1', '참든 유기농 야채수', '네이버 검색', 2),
      po('N2', 'A2', '2026-10-14T10:00:00', 20000, 0, null, '참든 야채수', null),
      po('V1', 'B1', '2026-10-13T11:00:00', 12000, 3000, 'K2', '[마이드림x참든] 참든 유기농 야채수 특가', '쇼핑커넥트 제휴', 3),
      po('N3', 'A3', '2026-10-15T00:00:00', 99999, 0, null, '범위 밖', null),
    ]);
    await db.insert(naverAdDaily).values([
      { date: '2026-10-13', campaignId: 'c1', campaignName: '자사몰_a', store: 'cafe24', impressions: 1000, clicks: 20, cost: '4000', conversions: '2', convRevenue: '50000', purchases: '1', purchaseRevenue: '40000', cartAdds: '3', rankWeighted: '2000' },
      { date: '2026-10-13', campaignId: 'c2', campaignName: '스토어_b', store: 'smartstore', impressions: 500, clicks: 10, cost: '1000', conversions: '1', convRevenue: '10000', purchases: '1', purchaseRevenue: '10000', cartAdds: '1', rankWeighted: '2000' },
      { date: '2026-10-14', campaignId: 'c1', campaignName: '자사몰_a', store: 'cafe24', impressions: 200, clicks: 0, cost: '300', conversions: '0', convRevenue: '0' },
    ]);
    await db.insert(naverDisplayAdDaily).values([
      { date: '2026-10-13', campaignId: 'g1', campaignName: 'GFA', impressions: 10000, clicks: 100, cost: '5000', conversions: '3', purchases: 2, cartAdds: 4, convRevenue: '30000', purchaseRevenue: '20000' },
      { date: '2026-10-14', campaignId: 'g1', campaignName: 'GFA', impressions: 0, clicks: 0, cost: '700', conversions: '0', purchases: 0, convRevenue: '0', purchaseRevenue: '0' },
    ]);
    await db.insert(cafe24Orders).values([
      // 트래커가 본 주문 A1(10-14, 31500) 이 전액 취소됨
      { orderId: 'A1', orderDate: kst('2026-10-14T10:04:00'), paymentAmount: '31500', paid: true, canceled: true },
      // 트래커에 없는 간편결제 주문 2건: 하나는 정상, 하나는 취소
      { orderId: 'E1', orderDate: kst('2026-10-13T09:00:00'), paymentAmount: '8000', paid: true, easypay: 'naverpay' },
      { orderId: 'E2', orderDate: kst('2026-10-13T09:30:00'), paymentAmount: '2000', paid: true, canceled: true, easypay: 'kakaopay' },
    ]);
  });
  const sum = (a: Array<number | null> | undefined) => (a ?? []).reduce<number>((x, y) => x + (y ?? 0), 0);

  it('smartstore total / excl vendor equal the dashboard split; buyers = distinct orders', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    const c = await getChartData(db, range, ['smartstore.total', 'smartstore.exclVendor', 'smartstore.buyers', 'smartstore.productAmount', 'smartstore.quantity']);
    expect(c.days).toEqual(['2026-10-12', '2026-10-13', '2026-10-14']);
    expect(sum(c.series['smartstore.total'])).toBe(d.ssSplit.total.revenue);
    expect(sum(c.series['smartstore.exclVendor'])).toBe(d.ssSplit.excl.revenue);
    expect(c.series['smartstore.total']).toEqual([0, 30000 + 3000 + 12000 + 3000, 20000]);
    expect(c.series['smartstore.exclVendor']).toEqual([0, 33000, 20000]);
    expect(sum(c.series['smartstore.buyers'])).toBe(d.ssSplit.total.orders);
    expect(c.series['smartstore.productAmount']).toEqual([0, 42000, 20000]);
    expect(c.series['smartstore.quantity']).toEqual([0, 5, 1]);
  });

  it('cafe24 sessions / cvr / paid total match the dashboard', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    const c = await getChartData(db, range, ['cafe24.sessions', 'cafe24.cvr', 'cafe24.paidTotal', 'cafe24.netSales', 'cafe24.productAmount', 'cafe24.quantity', 'cafe24.buyers']);
    expect(sum(c.series['cafe24.sessions'])).toBe(d.kpis.sessions);
    // 일별: 10-12 s5(구매) / 10-13 s3,s4(구매) / 10-14 s1(구매),s2
    expect(c.series['cafe24.sessions']).toEqual([1, 2, 2]);
    expect(c.series['cafe24.cvr']).toEqual([1, 0.5, 0.5]);
    expect(sum(c.series['cafe24.paidTotal'])).toBe(d.sales.cafe24.revenue);
    expect(c.series['cafe24.paidTotal']).toEqual([20000, 10000 + 8000 + 2000, 31500]);
    expect(c.series['cafe24.netSales']).toEqual([20000, 10000 + 8000, 0]);
    expect(c.series['cafe24.productAmount']).toEqual([0, 31500, 31500]) // items 단가×수량 (A2 의 결제금액 10000 과 별개);
    expect(c.series['cafe24.quantity']).toEqual([0, 1, 1]);
    expect(c.series['cafe24.buyers']).toEqual([1, 1, 1]);
  });

  it('cafe24 conversion rate is null on days without sessions', async () => {
    const r = resolveRange({ from: '2026-10-10', to: '2026-10-11' }, NOW);
    const c = await getChartData(db, r, ['cafe24.cvr', 'cafe24.sessions']);
    expect(c.series['cafe24.cvr']).toEqual([null, null]);
    expect(c.series['cafe24.sessions']).toEqual([0, 0]);
  });

  it('search / display ad cost equal /ads queries', async () => {
    const ads = await getAdsDashboard(db, range, range.prev, 'all');
    const disp = await getDisplayAds(db, range, 'all');
    const c = await getChartData(db, range, ['ads_search.cost', 'ads_search.cpc', 'ads_search.convRevenue', 'ads_display.cost', 'ads_display.cpm', 'ads_display.purchaseRoas', 'ads_display.purchases']);
    expect(sum(c.series['ads_search.cost'])).toBe(ads.kpis.cost);
    expect(c.series['ads_search.cost']).toEqual(ads.daily.map((p) => p.cost));
    expect(sum(c.series['ads_search.convRevenue'])).toBe(ads.kpis.revenue);
    expect(c.series['ads_search.cpc']).toEqual([null, 5000 / 30, null]);
    expect(sum(c.series['ads_display.cost'])).toBe(disp.totals.cost);
    expect(c.series['ads_display.cpm']).toEqual([null, 500, null]);
    expect(c.series['ads_display.purchaseRoas']).toEqual([null, 4, 0]);
    expect(sum(c.series['ads_display.purchases'])).toBe(2);
  });

  it('search ads purchase / ratio / rank metrics sum then divide', async () => {
    const ids = ['ads_search.purchases', 'ads_search.purchaseRevenue', 'ads_search.purchaseRoas', 'ads_search.cartAdds', 'ads_search.conversions', 'ads_search.cvr', 'ads_search.cpa', 'ads_search.roas', 'ads_search.avgRank'];
    const c = await getChartData(db, range, ids);
    // 10-13: 비용 5000, 클릭 30, 노출 1500, 전환 3, 전환매출 60000; 10-14: 비용 300, 클릭 0, 노출 200
    expect(c.series['ads_search.purchases']).toEqual([0, 2, 0]);
    expect(c.series['ads_search.purchaseRevenue']).toEqual([0, 50000, 0]);
    expect(c.series['ads_search.purchaseRoas']).toEqual([null, 10, 0]);
    expect(c.series['ads_search.cartAdds']).toEqual([0, 4, 0]);
    expect(c.series['ads_search.conversions']).toEqual([0, 3, 0]);
    expect(c.series['ads_search.cvr']).toEqual([null, 0.1, null]);
    expect(c.series['ads_search.cpa']).toEqual([null, 5000 / 3, null]);
    expect(c.series['ads_search.roas']).toEqual([null, 12, 0]);
    expect(c.series['ads_search.avgRank']).toEqual([null, 4000 / 1500, 0]);
  });

  it('display ads derived ratios', async () => {
    const c = await getChartData(db, range, ['ads_display.ctr', 'ads_display.cvr', 'ads_display.cpa', 'ads_display.roas', 'ads_display.cartAdds', 'ads_display.conversions']);
    expect(c.series['ads_display.ctr']).toEqual([null, 0.01, null]);
    expect(c.series['ads_display.cvr']).toEqual([null, 0.03, null]);
    expect(c.series['ads_display.cpa']).toEqual([null, 5000 / 3, null]);
    expect(c.series['ads_display.roas']).toEqual([null, 6, 0]);
    expect(c.series['ads_display.cartAdds']).toEqual([0, 4, 0]);
    expect(c.series['ads_display.conversions']).toEqual([0, 3, 0]);
  });

  it('distributions reuse dashboard helpers', async () => {
    const d = await getDashboard(db, range, range.prev, 'last');
    const c = await getChartData(db, range, ['cafe24.dist.channel', 'cafe24.dist.device', 'cafe24.dist.region', 'smartstore.dist.inflow']);
    expect(c.distributions['cafe24.dist.channel'].map((r) => [r.label, r.value])).toEqual(
      [...d.channels].sort((a, b) => b.sessions - a.sessions || a.channel.localeCompare(b.channel, 'ko')).map((r) => [r.channel, r.sessions]),
    );
    expect(c.distributions['cafe24.dist.device'].reduce((a, r) => a + r.value, 0)).toBe(d.devices.reduce((a, r) => a + r.sessions, 0));
    expect(c.distributions['cafe24.dist.region'].length).toBeGreaterThan(0);
    expect(c.distributions['smartstore.dist.inflow'].map((r) => [r.label, r.value])).toEqual([
      ['미확인', 1],
      ['쇼핑커넥트 제휴', 1],
      ['네이버 검색', 1],
    ].sort((a, b) => (b[1] as number) - (a[1] as number) || String(a[0]).localeCompare(String(b[0]), 'ko')));
  });

  it('ignores unknown / disabled ids in getChartData', async () => {
    const c = await getChartData(db, range, ['nope', 'coupang.sessions', 'smartstore.sessions', 'ads_search.clicks']);
    expect(Object.keys(c.series)).toEqual(['ads_search.clicks']);
  });
});

describe('chart type param', () => {
  it('parses line|bar|area, defaults to line', () => {
    expect(parseChartType(undefined)).toBe('line');
    expect(parseChartType('bar')).toBe('bar');
    expect(parseChartType(['area', 'bar'])).toBe('area');
    expect(parseChartType('pie')).toBe('line');
    expect(parseChartType('')).toBe('line');
  });
  it('keeps chart in the query only when not line', () => {
    expect(chartsQuery(['a.b'], '7d')).toBe('m=a.b&range=7d');
    expect(chartsQuery(['a.b'], '7d', 'bar')).toBe('m=a.b&range=7d&chart=bar');
    expect(chartsQuery(['a.b'], '2026-10-01~2026-10-10', 'area')).toBe('m=a.b&from=2026-10-01&to=2026-10-10&chart=area');
  });
});

describe('weekly bucketing (KST, Monday start)', () => {
  it('finds Monday boundaries', () => {
    expect(weekStartOf('2026-10-26')).toBe('2026-10-26'); // 월
    expect(weekStartOf('2026-11-01')).toBe('2026-10-26'); // 일 -> 직전 월
    expect(weekStartOf('2026-11-02')).toBe('2026-11-02'); // 월
    expect(weekStartOf('2026-12-31')).toBe('2026-12-28');
  });
  it('groups days into weeks, partial edges included', () => {
    const days = ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03'];
    expect(weekBuckets(days)).toEqual([
      { start: '2026-10-26', days: ['2026-10-30', '2026-10-31', '2026-11-01'] },
      { start: '2026-11-02', days: ['2026-11-02', '2026-11-03'] },
    ]);
  });
  it('sums raws then divides ratios, zero-fills missing days', () => {
    const days = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-11-02'];
    const raw = new Map([
      ['2026-10-26', { cost: 1000, clicks: 10, impressions: 100 }],
      ['2026-10-27', { cost: 3000, clicks: 30, impressions: 100 }],
    ]);
    const b = weekBuckets(days);
    expect(computeWeeklySeries(getMetric('ads_search.cost')!, raw, b)).toEqual([4000, 0]);
    expect(computeWeeklySeries(getMetric('ads_search.ctr')!, raw, b)).toEqual([0.2, null]); // 40/200, not mean of 0.1 and 0.3
    expect(computeWeeklySeries(getMetric('ads_search.cpc')!, raw, b)).toEqual([100, null]);
  });
});

describe('overlap detection', () => {
  const m = (...ids: string[]) => ids.map((id) => getMetric(id)!);
  it('flags overlapping sales metrics of the same channel', () => {
    expect(findOverlaps(m('smartstore.total', 'smartstore.exclVendor'))).toHaveLength(1);
    expect(findOverlaps(m('smartstore.total', 'smartstore.productAmount', 'smartstore.exclVendor'))[0]).toHaveLength(3);
    expect(findOverlaps(m('cafe24.paidTotal', 'cafe24.netSales'))).toHaveLength(1);
    expect(findOverlaps(m('cafe24.paidTotal', 'cafe24.productAmount'))).toHaveLength(1);
  });
  it('flags overlapping ad conversion metrics', () => {
    expect(findOverlaps(m('ads_search.convRevenue', 'ads_search.purchaseRevenue'))).toHaveLength(1);
    expect(findOverlaps(m('ads_search.conversions', 'ads_search.purchases'))).toHaveLength(1);
    expect(findOverlaps(m('ads_search.convRevenue', 'ads_display.purchaseRevenue'))).toEqual([]);
  });
  it('average rank is a non-stackable rank unit', () => {
    const r = getMetric('ads_search.avgRank')!;
    expect(r.unit).toBe('rank');
    expect(isAdditive(r)).toBe(false);
    expect(isAdditive(getMetric('ads_search.cpa')!)).toBe(false);
  });
  it('does not flag independent metrics', () => {
    expect(findOverlaps(m('cafe24.netSales', 'smartstore.total', 'ads_search.cost'))).toEqual([]);
    expect(findOverlaps(m('smartstore.total'))).toEqual([]);
    expect(findOverlaps(m('cafe24.quantity', 'smartstore.quantity'))).toEqual([]);
  });
  it('treats ratios and unit prices as non-additive', () => {
    expect(isAdditive(getMetric('ads_search.cost')!)).toBe(true);
    expect(isAdditive(getMetric('ads_search.ctr')!)).toBe(false);
    expect(isAdditive(getMetric('ads_search.cpc')!)).toBe(false);
    expect(isAdditive(getMetric('ads_display.cpm')!)).toBe(false);
  });
});

describe('saved views', () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });
  it('creates, lists and deletes', async () => {
    const a = await createView(db, { name: '  주간 비교 ', metrics: ['cafe24.netSales', 'ads_search.cost', 'cafe24.netSales'], range: '7d' }, null);
    expect(a.ok && a.view).toMatchObject({ name: '주간 비교', metrics: ['cafe24.netSales', 'ads_search.cost'], range: '7d' });
    const b = await createView(db, { name: '커스텀', metrics: ['smartstore.total'], range: '2026-10-01~2026-10-10' }, null);
    expect(b.ok).toBe(true);
    expect((await listViews(db)).map((v) => v.name)).toEqual(['주간 비교', '커스텀']);
    if (!a.ok) throw new Error('x');
    expect(await deleteView(db, a.view.id)).toEqual({ ok: true });
    expect(await deleteView(db, a.view.id)).toMatchObject({ ok: false });
    expect(await deleteView(db, 'abc')).toMatchObject({ ok: false });
    expect(await listViews(db)).toHaveLength(1);
  });
  it('stores chart type; old/missing defaults to null (=line); rejects invalid', async () => {
    const base = { name: 'c', metrics: ['cafe24.netSales'], range: '7d' };
    const a = await createView(db, { ...base, chart: 'area' }, null);
    expect(a.ok && a.view.chart).toBe('area');
    const b = await createView(db, base, null);
    expect(b.ok && b.view.chart).toBeNull();
    expect(await createView(db, { ...base, chart: 'pie' }, null)).toMatchObject({ ok: false });
    for (const v of await listViews(db)) if (v.name === 'c') await deleteView(db, v.id);
  });
  it('validates name, metrics and range', async () => {
    const ok = { name: 'x', metrics: ['cafe24.netSales'], range: '30d' };
    expect(await createView(db, { ...ok, name: ' ' }, null)).toMatchObject({ ok: false });
    expect(await createView(db, { ...ok, name: 'a'.repeat(41) }, null)).toMatchObject({ ok: false });
    expect((await createView(db, { ...ok, name: 'a'.repeat(40) }, null)).ok).toBe(true);
    expect(await createView(db, { ...ok, metrics: [] }, null)).toMatchObject({ ok: false });
    expect(await createView(db, { ...ok, metrics: ['bogus.id'] }, null)).toMatchObject({ ok: false });
    expect(await createView(db, { ...ok, metrics: ['coupang.cvr'] }, null)).toMatchObject({ ok: false });
    expect(await createView(db, { ...ok, range: 'forever' }, null)).toMatchObject({ ok: false });
    expect(await createView(db, { ...ok, range: '2026-10-01' }, null)).toMatchObject({ ok: false });
    expect(await createView(db, 'junk', null)).toMatchObject({ ok: false });
  });
});
