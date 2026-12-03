import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { naverAdDaily } from '@/db/schema';
import { getAdsDashboard } from './ads';
import { combineAdTotals, deleteRow, getDisplayAds, manualCampaignId, previewUpload, saveManual, saveUpload } from './display-ads';
import { resolveRange } from './range';

const HEADER = '캠페인 이름,캠페인 ID,기간,캠페인 목적,캠페인 예산,총비용,노출수,클릭수,총 전환수,구매완료 수,장바구니 담기 수,총 전환매출액,구매완료 전환매출액';
const TODAY = '2026-11-03';
const csv = (...rows: string[]) => '﻿' + [HEADER, ...rows].join('\r\n') + '\r\n';
const R1 = '테스트 부스트,9001,2026.11.02.,ADVoost 쇼핑,자동 할당,1000,200,10,2,1,1,30000,20000';
const R2 = '테스트 부스트,9001,2026.11.01.,ADVoost 쇼핑,자동 할당,"2,000",400,20,0,0,0,0,0';
const R3 = '다른 캠페인,9002,2026.11.02.,ADVoost 쇼핑,50000.000,500,100,5,1,1,0,10000,10000';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
const range = resolveRange({ from: '2026-11-01', to: '2026-11-02' }, new Date('2026-11-03T03:00:00Z'));

describe('previewUpload / saveUpload', () => {
  it('previews totals, range and campaigns without writing', async () => {
    const res = await previewUpload(db, csv(R1, R2, R3), TODAY);
    if (!res.ok) throw new Error(res.error);
    expect(res.preview).toMatchObject({
      rowCount: 3, dateFrom: '2026-11-01', dateTo: '2026-11-02', overwriteCount: 0, errors: [],
      totals: { cost: 3500, impressions: 700, clicks: 35, conversions: 3, convRevenue: 40000, purchaseRevenue: 30000 },
    });
    expect(res.preview.campaigns.map((c) => [c.name, c.rows, c.cost])).toEqual([['테스트 부스트', 2, 3000], ['다른 캠페인', 1, 500]]);
    expect((await getDisplayAds(db, range, 'all')).totals.cost).toBe(0);
  });

  it('saves, then overwrites the same date + campaign id and reports it in the preview', async () => {
    expect(await saveUpload(db, csv(R1, R2, R3), 1, TODAY)).toEqual({ ok: true, saved: 3, overwritten: 0, dateFrom: '2026-11-01', dateTo: '2026-11-02', campaigns: 2 });
    const changed = R1.replace(',1000,200,10,', ',1500,250,12,');
    const prev = await previewUpload(db, csv(changed), TODAY);
    if (!prev.ok) throw new Error(prev.error);
    expect(prev.preview.overwriteCount).toBe(1);
    expect(prev.preview.overwrites[0]).toMatchObject({ date: '2026-11-02', campaignId: '9001', oldCost: 1000, newCost: 1500 });
    expect(await saveUpload(db, csv(changed), 1, TODAY)).toEqual({ ok: true, saved: 1, overwritten: 1, dateFrom: '2026-11-02', dateTo: '2026-11-02', campaigns: 1 });
    const d = await getDisplayAds(db, range, 'all');
    expect(d.totals).toMatchObject({ cost: 4000, clicks: 37, convRevenue: 40000, purchaseRevenue: 30000, purchases: 2 });
    expect(d.details).toHaveLength(3);
  });

  it('refuses to save a file with row errors and writes nothing', async () => {
    const res = await saveUpload(db, csv(R1, R3.replace(',500,', ',abc,')), 1, TODAY);
    expect(res).toMatchObject({ ok: false });
    expect((await getDisplayAds(db, range, 'all')).details).toHaveLength(0);
  });

  it('rejects files without the required header', async () => {
    expect(await saveUpload(db, 'a,b\n1,2\n', 1, TODAY)).toMatchObject({ ok: false });
  });
});

describe('manual entry', () => {
  const base = { date: '2026-11-02', campaignName: '수기 캠페인 #1', campaignId: '', cost: '1200', impressions: '300', clicks: '12', conversions: '1', convRevenue: '50000', purchaseRevenue: '40000' };

  it('creates with a generated manual-<slug> id, edits, rejects duplicates, deletes', async () => {
    expect(manualCampaignId('수기 캠페인 #1')).toBe('manual-수기-캠페인-1');
    expect(manualCampaignId('###')).toMatch(/^manual-[0-9a-f]{8}$/);
    expect(await saveManual(db, base, 1, TODAY)).toEqual({ ok: true });
    let d = await getDisplayAds(db, range, 'all');
    expect(d.details[0]).toMatchObject({ campaignId: 'manual-수기-캠페인-1', source: 'manual', cost: 1200 });

    expect(await saveManual(db, base, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, editing: true, cost: '1800' }, 1, TODAY)).toEqual({ ok: true });
    d = await getDisplayAds(db, range, 'all');
    expect(d.details).toHaveLength(1);
    expect(d.details[0].cost).toBe(1800);

    expect(await deleteRow(db, '2026-11-02', 'manual-수기-캠페인-1')).toEqual({ ok: true });
    expect(await deleteRow(db, '2026-11-02', 'manual-수기-캠페인-1')).toMatchObject({ ok: false });
    expect((await getDisplayAds(db, range, 'all')).details).toHaveLength(0);
  });

  it('keeps purchases/cart adds/objective of an uploaded row when edited, and flips source to manual', async () => {
    await saveUpload(db, csv(R1), 1, TODAY);
    await saveManual(db, { ...base, editing: true, campaignId: '9001', campaignName: '테스트 부스트' }, 1, TODAY);
    const d = await getDisplayAds(db, range, 'all');
    expect(d.details[0]).toMatchObject({ source: 'manual', purchases: 1 });
    expect(d.campaigns[0].objective).toBe('ADVoost 쇼핑');
  });

  it('validates input', async () => {
    expect(await saveManual(db, { ...base, campaignName: '' }, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, cost: '-5' }, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, cost: 'abc' }, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, date: '2026-13-01' }, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, date: '2026-11-10' }, 1, TODAY)).toMatchObject({ ok: false });
    expect(await saveManual(db, { ...base, campaignName: 'x'.repeat(201) }, 1, TODAY)).toMatchObject({ ok: false });
  });
});

describe('store filter and combined ad totals', () => {
  it('counts display spend as smartstore only and adds it to search totals', async () => {
    await saveUpload(db, csv(R1, R3), 1, TODAY);
    await db.insert(naverAdDaily).values([
      { date: '2026-11-02', campaignId: 'c1', campaignName: 'SA_자사몰PC', store: 'cafe24', cost: '10000', convRevenue: '100000', clicks: 50 },
      { date: '2026-11-02', campaignId: 'c2', campaignName: 'SA_스마트스토어', store: 'smartstore', cost: '6000', convRevenue: '60000', clicks: 20 },
    ]);
    const search = (await getAdsDashboard(db, range, range.prev, 'all')).kpis;
    const disp = (await getDisplayAds(db, range, 'all')).totals;
    expect(combineAdTotals(search, disp)).toMatchObject({ searchCost: 16000, displayCost: 1500, cost: 17500, revenue: 200000 });
    expect(combineAdTotals(search, disp).roas).toBeCloseTo(200000 / 17500);
    expect((await getDisplayAds(db, range, 'smartstore')).totals.cost).toBe(1500);
    expect((await getDisplayAds(db, range, 'cafe24')).totals.cost).toBe(0);
  });
});
