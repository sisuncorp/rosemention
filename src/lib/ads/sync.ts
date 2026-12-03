import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { naverAdDaily, type NewNaverAdDaily, type SyncState } from '@/db/schema';
import { addDays, todayKst } from '@/lib/queries/range';
import { acquireSyncLock, errorMessage, getSyncState, maybeSync, updateSyncState } from '@/lib/sync/state';
import { createSearchAdClient, searchAdCredentials, type SearchAdClient } from './client';
import { fetchConversionDay, type CampaignConversion } from './conversions';

export const ADS_SYNC_KEY = 'naver_ads';
const REFETCH_DAYS = 3; // Naver adjusts stats (conversions especially) for a few days
/** Naver keeps conversion-detail reports for 45 days. */
export const CONVERSION_RETENTION_DAYS = 44;
/** Cron budget is 60s; leave room for the last report to finish. */
const CONVERSION_BUDGET_MS = 40_000;
const STAT_FIELDS = ['impCnt', 'clkCnt', 'salesAmt', 'ccnt', 'convAmt', 'avgRnk'];

export type AdStore = 'cafe24' | 'smartstore';

/** Campaigns are named per store: "SA_스마트스토어", "쇼검_스토어_전체상품", "스토어_브랜드" → smartstore; the rest → cafe24. */
export function storeOfCampaign(name: string): AdStore {
  return /스마트\s*스토어|스토어/.test(name) ? 'smartstore' : 'cafe24';
}

export const CAMPAIGN_TYPE_LABELS: Record<string, string> = {
  WEB_SITE: '파워링크',
  SHOPPING: '쇼핑검색',
  BRAND_SEARCH: '브랜드검색',
  POWER_CONTENTS: '파워콘텐츠',
  PLACE: '플레이스',
};

type Campaign = { nccCampaignId: string; name: string; campaignTp?: string };
type StatRow = { id: string; impCnt?: number; clkCnt?: number; salesAmt?: number; ccnt?: number; convAmt?: number; avgRnk?: number };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Per-campaign stats for one KST day (all campaigns in chunks of 100 ids). */
export async function fetchAdDay(client: SearchAdClient, campaigns: Campaign[], day: string): Promise<NewNaverAdDaily[]> {
  const byId = new Map(campaigns.map((c) => [c.nccCampaignId, c]));
  const out: NewNaverAdDaily[] = [];
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const res = await client.get<{ data?: StatRow[] }>('/stats', {
      ids: ids.slice(i, i + 100),
      fields: JSON.stringify(STAT_FIELDS),
      timeRange: JSON.stringify({ since: day, until: day }),
    });
    for (const r of res.data ?? []) {
      const c = byId.get(r.id);
      if (!c) continue;
      const impressions = num(r.impCnt);
      const row: NewNaverAdDaily = {
        date: day,
        campaignId: c.nccCampaignId,
        campaignName: c.name,
        campaignType: c.campaignTp ?? null,
        store: storeOfCampaign(c.name),
        impressions,
        clicks: num(r.clkCnt),
        cost: String(num(r.salesAmt)),
        conversions: String(num(r.ccnt)),
        convRevenue: String(num(r.convAmt)),
        rankWeighted: String(num(r.avgRnk) * impressions),
        syncedAt: new Date(),
      };
      // Skip all-zero rows (paused campaigns) to keep the table small.
      if (impressions || row.clicks || num(r.salesAmt) || num(r.ccnt)) out.push(row);
    }
  }
  return out;
}

export async function upsertAdDaily(db: Db, rows: NewNaverAdDaily[]): Promise<void> {
  if (!rows.length) return;
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await db
    .insert(naverAdDaily)
    .values(rows)
    .onConflictDoUpdate({
      target: [naverAdDaily.date, naverAdDaily.campaignId],
      set: {
        campaignName: ex('campaign_name'),
        campaignType: ex('campaign_type'),
        store: ex('store'),
        impressions: ex('impressions'),
        clicks: ex('clicks'),
        cost: ex('cost'),
        conversions: ex('conversions'),
        convRevenue: ex('conv_revenue'),
        rankWeighted: ex('rank_weighted'),
        syncedAt: ex('synced_at'),
      },
    });
}

/**
 * Write one day's per-campaign purchase / add-to-cart sums onto naver_ad_daily. Existing (date, campaign) rows are
 * updated in place; a campaign with conversions but no stats row gets a new row (name/type from the campaign list).
 */
export async function applyConversions(db: Db, day: string, campaigns: Campaign[], conv: Map<string, CampaignConversion>): Promise<number> {
  const byId = new Map(campaigns.map((c) => [c.nccCampaignId, c]));
  const rows: NewNaverAdDaily[] = [];
  for (const [id, v] of conv) {
    const c = byId.get(id);
    if (!c) continue;
    rows.push({
      date: day,
      campaignId: id,
      campaignName: c.name,
      campaignType: c.campaignTp ?? null,
      store: storeOfCampaign(c.name),
      purchases: String(v.purchases),
      purchaseRevenue: String(v.purchaseRevenue),
      cartAdds: String(v.cartAdds),
      syncedAt: new Date(),
    });
  }
  if (!rows.length) return 0;
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await db
    .insert(naverAdDaily)
    .values(rows)
    .onConflictDoUpdate({
      target: [naverAdDaily.date, naverAdDaily.campaignId],
      set: { purchases: ex('purchases'), purchaseRevenue: ex('purchase_revenue'), cartAdds: ex('cart_adds') },
    });
  return rows.length;
}

export type BackfillOptions = {
  /** default true; false = stats only */
  conversions?: boolean;
  /** stop starting new conversion reports after this epoch ms */
  deadlineMs?: number;
  now?: () => Date;
  reportTimeoutMs?: number;
  pollMs?: number;
  onConversion?: (day: string, n: number | 'none' | 'skipped' | 'error') => void;
};

/** Re-fetch KST days [from, to] (idempotent). Campaign list is read once per call. */
export async function backfillAds(
  db: Db,
  client: SearchAdClient,
  from: string,
  to: string,
  onDay?: (day: string, n: number) => void,
  opts: BackfillOptions = {},
): Promise<number> {
  const campaigns = (await client.get<Campaign[]>('/ncc/campaigns')) ?? [];
  let total = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const rows = await fetchAdDay(client, campaigns, day);
    await upsertAdDaily(db, rows);
    onDay?.(day, rows.length);
    total += rows.length;
  }
  if (opts.conversions !== false) {
    const now = opts.now ?? (() => new Date());
    const earliest = addDays(todayKst(now()), -CONVERSION_RETENTION_DAYS);
    // newest day first: if the deadline hits, the most recent (most useful) days are already done
    for (let day = to; day >= from; day = addDays(day, -1)) {
      if (day < earliest) break;
      if (opts.deadlineMs !== undefined && Date.now() > opts.deadlineMs) {
        opts.onConversion?.(day, 'skipped');
        continue;
      }
      try {
        const conv = await fetchConversionDay(client, day, { timeoutMs: opts.reportTimeoutMs, pollMs: opts.pollMs });
        const n = conv === null ? 'none' : await applyConversions(db, day, campaigns, conv);
        opts.onConversion?.(day, n);
      } catch (e) {
        console.error(`[naver_ads] conversion report ${day} failed:`, errorMessage(e));
        opts.onConversion?.(day, 'error');
      }
    }
  }
  return total;
}

export type AdsSyncResult =
  | { status: 'skipped'; reason: 'not_configured' | 'locked' }
  | { status: 'ok'; upserted: number }
  | { status: 'error'; error: string };

export function getAdsSyncState(db: Db): Promise<SyncState | null> {
  return getSyncState(db, ADS_SYNC_KEY);
}

/** Incremental sync: re-reads from (last run day - 3) through today. Never throws. */
export async function syncAds(db: Db, opts: { client?: SearchAdClient; now?: () => Date } = {}): Promise<AdsSyncResult> {
  const creds = opts.client ? null : searchAdCredentials();
  if (!opts.client && !creds) return { status: 'skipped', reason: 'not_configured' };
  const now = opts.now ?? (() => new Date());
  const startedAt = now();
  try {
    const state = await acquireSyncLock(db, ADS_SYNC_KEY, startedAt);
    if (!state) return { status: 'skipped', reason: 'locked' };
    try {
      const client = opts.client ?? createSearchAdClient(creds!);
      const today = todayKst(startedAt);
      const from = addDays(state.cursor ? todayKst(state.cursor) : today, -REFETCH_DAYS);
      const upserted = await backfillAds(db, client, from, today, undefined, { now, deadlineMs: startedAt.getTime() + CONVERSION_BUDGET_MS });
      await updateSyncState(db, ADS_SYNC_KEY, { cursor: startedAt, lastSuccessAt: now(), lastError: null, lockedUntil: null });
      return { status: 'ok', upserted };
    } catch (e) {
      const error = errorMessage(e);
      console.error('[naver_ads] sync failed:', error);
      await updateSyncState(db, ADS_SYNC_KEY, { lastError: error, lockedUntil: null }).catch(() => {});
      return { status: 'error', error };
    }
  } catch (e) {
    const error = errorMessage(e);
    console.error('[naver_ads] sync failed:', error);
    return { status: 'error', error };
  }
}

export async function maybeSyncAds(db: Db, opts: { background?: (p: Promise<unknown>) => void } = {}): Promise<void> {
  if (!searchAdCredentials()) return;
  await maybeSync(db, ADS_SYNC_KEY, () => syncAds(db), opts);
}
