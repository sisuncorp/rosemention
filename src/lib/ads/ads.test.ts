import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '@/db/client';
import { naverAdDaily } from '@/db/schema';
import { getAdsDashboard } from '@/lib/queries/ads';
import { resolveRange } from '@/lib/queries/range';
import { NOW } from '@/lib/queries/test-fixture';
import { createSearchAdClient, signRequest, type SearchAdClient } from './client';
import { parseConversionTsv } from './conversions';
import { applyConversions, backfillAds, getAdsSyncState, storeOfCampaign, syncAds } from './sync';

describe('storeOfCampaign', () => {
  it('splits the real campaign names by store', () => {
    expect(storeOfCampaign('SA_스마트스토어')).toBe('smartstore');
    expect(storeOfCampaign('쇼검_스토어_전체상품')).toBe('smartstore');
    expect(storeOfCampaign('스토어_브랜드')).toBe('smartstore');
    expect(storeOfCampaign('SA_자사몰PC')).toBe('cafe24');
    expect(storeOfCampaign('자사몰_쇼핑 브랜드형 광고')).toBe('cafe24');
  });
});

describe('searchad client', () => {
  it('signs timestamp.method.path with HMAC-SHA256', () => {
    const want = createHmac('sha256', 'sk').update('1.GET./stats').digest('base64');
    expect(signRequest('sk', '1', 'GET', '/stats')).toBe(want);
  });
  it('repeats ids params and retries 429', async () => {
    const urls: string[] = [];
    let n = 0;
    const client = createSearchAdClient(
      { apiKey: 'k', secretKey: 's', customerId: 'c' },
      {
        retryDelayMs: 0,
        fetch: async (url, init) => {
          urls.push(url);
          expect(init.headers['X-Customer']).toBe('c');
          return n++ === 0 ? { status: 429, json: async () => ({}) } : { status: 200, json: async () => ({ data: [] }) };
        },
      },
    );
    await client.get('/stats', { ids: ['a', 'b'] });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('ids=a&ids=b');
  });
});

const CAMPAIGNS = [
  { nccCampaignId: 'c1', name: 'SA_자사몰PC', campaignTp: 'WEB_SITE' },
  { nccCampaignId: 'c2', name: 'SA_스마트스토어', campaignTp: 'WEB_SITE' },
  { nccCampaignId: 'c3', name: '꺼진 캠페인', campaignTp: 'SHOPPING' },
];

const stub = {
  post: async () => ({ status: 'NONE', reportJobId: 1 }) as never, // no conversion data
  delete: async () => {},
  download: async () => '',
};

function fakeClient(days: string[]): SearchAdClient {
  return {
    ...stub,
    async get(path, params) {
      if (path === '/ncc/campaigns') return CAMPAIGNS as never;
      const { since } = JSON.parse(String(params?.timeRange));
      days.push(since);
      return {
        data: [
          { id: 'c1', impCnt: 1000, clkCnt: 10, salesAmt: 5000, ccnt: 2, convAmt: 60000, avgRnk: 2 },
          { id: 'c2', impCnt: 500, clkCnt: 5, salesAmt: 3000, ccnt: 1, convAmt: 30000, avgRnk: 4 },
          { id: 'c3', impCnt: 0, clkCnt: 0, salesAmt: 0, ccnt: 0, convAmt: 0, avgRnk: 0 },
        ],
      } as never;
    },
  };
}

describe('syncAds + getAdsDashboard', () => {
  it('stores per-campaign days (re-reading the last 3) and aggregates by store', async () => {
    const db = await createTestDb();
    const days: string[] = [];
    const r = await syncAds(db, { client: fakeClient(days), now: () => NOW });
    expect(r).toEqual({ status: 'ok', upserted: 8 });
    expect(days).toEqual(['2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14']);
    expect((await getAdsSyncState(db))?.lockedUntil).toBeNull();
    // all-zero campaign rows are skipped; re-running is idempotent
    await syncAds(db, { client: fakeClient([]), now: () => NOW });
    expect(await db.select().from(naverAdDaily)).toHaveLength(8);

    const range = resolveRange({ from: '2026-10-13', to: '2026-10-14' }, NOW);
    const all = await getAdsDashboard(db, range, range.prev, 'all');
    expect(all.kpis).toMatchObject({ impressions: 3000, clicks: 30, cost: 16000, conversions: 6, revenue: 180000 });
    expect(all.kpis.roas).toBeCloseTo(11.25);
    expect(all.kpis.ctr).toBeCloseTo(0.01);
    expect(all.kpis.avgRank).toBeCloseTo((2 * 2000 + 4 * 1000) / 3000);
    expect(all.prevKpis.cost).toBe(16000);
    expect(all.daily).toEqual([
      { date: '2026-10-13', cost: 8000, revenue: 90000, clicks: 15, conversions: 3 },
      { date: '2026-10-14', cost: 8000, revenue: 90000, clicks: 15, conversions: 3 },
    ]);
    expect(all.campaigns.map((c) => [c.name, c.store, c.cost])).toEqual([
      ['SA_자사몰PC', 'cafe24', 10000],
      ['SA_스마트스토어', 'smartstore', 6000],
    ]);
    const ss = await getAdsDashboard(db, range, range.prev, 'smartstore');
    expect(ss.kpis).toMatchObject({ cost: 6000, revenue: 60000 });
    expect(ss.campaigns).toHaveLength(1);
  });
});

const TSV = [
  ['20261102', '1', 'c1', 'g', 'k', 'a', 'b', '14', '02', '8753', 'M', '2', 'purchase', '1', '92300'],
  ['20261102', '1', 'c1', 'g', 'k', 'a', 'b', '15', '02', '8753', 'P', '1', 'purchase', '2', '30000'],
  ['20261102', '1', 'c1', 'g', 'k', 'a', 'b', '15', '02', '8753', 'P', '1', 'add_to_cart', '3', '5000'],
  ['20261102', '1', 'c2', 'g', 'k', 'a', 'b', '15', '02', '8753', 'P', '1', 'add_to_cart', '1', '0'],
  ['20261102', '1', 'c2', 'g', 'k', 'a', 'b', '15', '02', '8753', 'P', '1', 'other_conv', '9', '9'],
]
  .map((r) => r.join('\t'))
  .join('\n');

describe('conversion detail report', () => {
  it('sums purchase and add_to_cart per campaign (direct + indirect)', () => {
    const m = parseConversionTsv(TSV + '\n');
    expect(m.get('c1')).toEqual({ purchases: 3, purchaseRevenue: 122300, cartAdds: 3 });
    expect(m.get('c2')).toEqual({ purchases: 0, purchaseRevenue: 0, cartAdds: 1 });
    expect(m.size).toBe(2);
  });

  it('signed POST / DELETE / download use the right method, path and body', async () => {
    const calls: { url: string; method?: string; body?: string; sig: string }[] = [];
    const client = createSearchAdClient(
      { apiKey: 'k', secretKey: 's', customerId: 'c' },
      {
        retryDelayMs: 0,
        fetch: async (url, init) => {
          calls.push({ url, method: init.method, body: init.body, sig: init.headers['X-Signature'] });
          return { status: 200, json: async () => ({ ok: 1 }), text: async () => 'raw-text' };
        },
      },
    );
    await client.post('/stat-reports', { reportTp: 'AD_CONVERSION_DETAIL' });
    await client.delete('/stat-reports/9');
    expect(await client.download('https://api.searchad.naver.com/report-download?authtoken=x&reportJobId=9')).toBe('raw-text');
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['POST', 'https://api.searchad.naver.com/stat-reports'],
      ['DELETE', 'https://api.searchad.naver.com/stat-reports/9'],
      ['GET', 'https://api.searchad.naver.com/report-download?authtoken=x&reportJobId=9'],
    ]);
    expect(calls[0].body).toBe('{"reportTp":"AD_CONVERSION_DETAIL"}');
  });

  it('backfill upserts conversions into stats rows and inserts rows for campaigns without stats', async () => {
    const db = await createTestDb();
    const deleted: string[] = [];
    const client: SearchAdClient = {
      ...fakeClient([]),
      post: async () => ({ reportJobId: 7, status: 'REGIST' }) as never,
      get: (async (path: string, params?: Record<string, string | string[]>) => {
        if (path === '/stat-reports/7') return { status: 'BUILT', downloadUrl: 'https://api.searchad.naver.com/report-download?x=1' };
        return fakeClient([]).get(path, params);
      }) as SearchAdClient['get'],
      download: async () => TSV.replace(/c2/g, 'c3'),
      delete: async (p) => void deleted.push(p),
    };
    await backfillAds(db, client, '2026-10-14', '2026-10-14', undefined, { now: () => NOW, pollMs: 1 });
    expect(deleted).toEqual(['/stat-reports/7']);
    const rows = await db.select().from(naverAdDaily);
    const by = Object.fromEntries(rows.map((r) => [r.campaignId, r]));
    expect(by.c1).toMatchObject({ cost: '5000.00', purchases: '3.00', purchaseRevenue: '122300.00', cartAdds: '3.00' });
    expect(by.c2).toMatchObject({ purchases: '0.00' }); // stats row untouched
    expect(by.c3).toMatchObject({ campaignName: '꺼진 캠페인', campaignType: 'SHOPPING', cost: '0.00', impressions: 0, cartAdds: '1.00' });
    // stats re-sync keeps conversion columns
    await backfillAds(db, fakeClient([]), '2026-10-14', '2026-10-14', undefined, { conversions: false });
    expect((await db.select().from(naverAdDaily)).find((r) => r.campaignId === 'c1')?.purchases).toBe('3.00');
  });

  it('skips conversion reports older than 44 days and tolerates report errors', async () => {
    const db = await createTestDb();
    let posts = 0;
    const client: SearchAdClient = { ...fakeClient([]), post: async () => { posts++; throw new Error('boom'); } };
    await backfillAds(db, client, '2026-08-01', '2026-10-14', undefined, { now: () => NOW });
    expect(posts).toBe(45); // 10-14 back to 08-31 (today(KST 10-14) - 44)
    await applyConversions(db, '2026-10-14', CAMPAIGNS, new Map());
  });
});
