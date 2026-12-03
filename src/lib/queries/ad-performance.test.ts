import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { naverAdDaily, naverDisplayAdDaily } from '@/db/schema';
import { aggregateAds, displayCtype, getAdPerformance, parseAdType, parseCtype, type AdFilters } from './ad-performance';
import { resolveRange } from './range';
import { NOW } from './test-fixture';

let db: Db;
const range = resolveRange({ from: '2026-10-13', to: '2026-10-14' }, NOW);

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(naverAdDaily).values([
    { date: '2026-10-13', campaignId: 's1', campaignName: 'SA_자사몰PC', campaignType: 'WEB_SITE', store: 'cafe24', impressions: 1000, clicks: 20, cost: '4000', conversions: '2', convRevenue: '50000', purchases: '1', purchaseRevenue: '40000' },
    { date: '2026-10-14', campaignId: 's1', campaignName: 'SA_자사몰PC', campaignType: 'WEB_SITE', store: 'cafe24', impressions: 1000, clicks: 20, cost: '2000', conversions: '0', convRevenue: '0' },
    { date: '2026-10-13', campaignId: 's2', campaignName: '쇼검_스토어', campaignType: 'SHOPPING', store: 'smartstore', impressions: 500, clicks: 10, cost: '1000', conversions: '1', convRevenue: '10000', purchases: '1', purchaseRevenue: '10000' },
    // 이전 기간 (10-11 ~ 10-12)
    { date: '2026-10-12', campaignId: 's2', campaignName: '쇼검_스토어', campaignType: 'SHOPPING', store: 'smartstore', impressions: 100, clicks: 5, cost: '500', conversions: '1', convRevenue: '2500' },
  ]);
  await db.insert(naverDisplayAdDaily).values([
    { date: '2026-10-13', campaignId: 'g1', campaignName: '부스트', objective: 'ADVoost 쇼핑', impressions: 10000, clicks: 100, cost: '5000', conversions: '3', purchases: 2, convRevenue: '30000', purchaseRevenue: '20000' },
    { date: '2026-10-14', campaignId: 'g2', campaignName: '전환', objective: '웹사이트  전환', impressions: 2000, clicks: 20, cost: '1000', conversions: '1', purchases: 1, convRevenue: '4000', purchaseRevenue: '4000' },
  ]);
});

const get = (f: Partial<AdFilters>) => getAdPerformance(db, range, range.prev, { store: 'all', type: 'all', ctype: 'all', ...f });

describe('ad performance filters', () => {
  it('all: combines search + display with sum-then-divide ratios', async () => {
    const p = await get({});
    expect(p.totals).toMatchObject({ cost: 13000, impressions: 14500, clicks: 170, conversions: 7, convRevenue: 94000, purchases: 5, purchaseRevenue: 74000 });
    expect(p.totals.ctr).toBeCloseTo(170 / 14500);
    expect(p.totals.cpc).toBeCloseTo(13000 / 170);
    expect(p.totals.roas).toBeCloseTo(94000 / 13000);
    expect(p.totals.purchaseRoas).toBeCloseTo(74000 / 13000);
    expect(p.totals.cpm).toBeCloseTo((13000 / 14500) * 1000);
    expect(p.campaigns.map((c) => [c.kind, c.name])).toEqual([['search', 'SA_자사몰PC'], ['display', '부스트'], ['display', '전환'], ['search', '쇼검_스토어']]);
    expect(p.prevTotals).toMatchObject({ cost: 500, convRevenue: 2500 });
    expect(p.daily.map((d) => [d.date, d.cost])).toEqual([['2026-10-13', 10000], ['2026-10-14', 3000]]);
  });

  it('search / display only', async () => {
    const s = await get({ type: 'search' });
    expect(s.totals).toMatchObject({ cost: 7000, convRevenue: 60000 });
    expect(s.campaigns.every((c) => c.kind === 'search')).toBe(true);
    const d = await get({ type: 'display' });
    expect(d.totals).toMatchObject({ cost: 6000, purchaseRevenue: 24000 });
    expect(d.totals.roas).toBeCloseTo(34000 / 6000);
  });

  it('store filter: display rows are smartstore only', async () => {
    const c = await get({ store: 'cafe24' });
    expect(c.totals.cost).toBe(6000);
    expect(c.campaigns.map((x) => x.kind)).toEqual(['search']);
    const ss = await get({ store: 'smartstore' });
    expect(ss.totals.cost).toBe(7000); // 쇼검 1000 + GFA 6000
    expect(ss.availability.kinds).toEqual({ search: true, display: true });
    expect(c.availability.kinds).toEqual({ search: true, display: false });
  });

  it('campaign type filter within each kind', async () => {
    expect((await get({ type: 'search', ctype: 'SHOPPING' })).totals.cost).toBe(1000);
    expect((await get({ type: 'search', ctype: 'WEB_SITE' })).totals.cost).toBe(6000);
    expect((await get({ type: 'search', ctype: 'PLACE' })).totals.cost).toBe(0);
    expect((await get({ type: 'display', ctype: 'advoost' })).totals.cost).toBe(5000);
    expect((await get({ type: 'display', ctype: 'conversion' })).totals.cost).toBe(1000);
    expect((await get({ type: 'display', ctype: 'awareness' })).campaigns).toEqual([]);
  });

  it('marks ctype options without data as unavailable', async () => {
    const s = await get({ type: 'search' });
    expect(s.availability.ctypes).toEqual({ WEB_SITE: true, SHOPPING: true });
    const d = await get({ type: 'display' });
    expect(d.availability.ctypes).toEqual({ advoost: true, conversion: true });
  });

  it('empty selection yields zero ratios, not NaN', async () => {
    const p = await get({ type: 'search', ctype: 'PLACE' });
    expect(p.totals).toMatchObject({ ctr: 0, cpc: 0, roas: 0, purchaseRoas: 0, cpm: 0 });
  });

  it('aggregateAds ignores ctype when type=all', () => {
    const rows = [{ kind: 'search' as const, date: '2026-10-13', campaignId: 'x', name: 'x', ctype: 'PLACE', store: 'cafe24', impressions: 1, clicks: 1, cost: 1, conversions: 0, convRevenue: 0, purchases: 0, purchaseRevenue: 0, cartAdds: 0 }];
    expect(aggregateAds(rows, { store: 'all', type: 'all', ctype: 'SHOPPING' }, range, range.prev).totals.cost).toBe(1);
  });
});

describe('param parsing', () => {
  it('validates type and ctype', () => {
    expect(parseAdType('search')).toBe('search');
    expect(parseAdType('x')).toBe('all');
    expect(parseCtype('search', 'SHOPPING')).toBe('SHOPPING');
    expect(parseCtype('search', 'advoost')).toBe('all');
    expect(parseCtype('all', 'SHOPPING')).toBe('all');
    expect(parseCtype('display', 'advoost')).toBe('advoost');
  });
  it('classifies display objectives tolerant of spacing', () => {
    expect(displayCtype('ADVoost 쇼핑')).toBe('advoost');
    expect(displayCtype('ADVOOST쇼핑')).toBe('advoost');
    expect(displayCtype('웹사이트 전환')).toBe('conversion');
    expect(displayCtype('웹사이트전환')).toBe('conversion');
    expect(displayCtype('인지도 및 트래픽')).toBe('awareness');
    expect(displayCtype('앱 설치')).toBe('other');
    expect(displayCtype(null)).toBe('other');
  });
});
