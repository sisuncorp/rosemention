import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { Store } from './dashboard';
import { eachDay, type DateRange } from './range';
import { rows } from './util';

export type AdKpis = {
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  revenue: number;
  ctr: number; // ratios (0..1, ROAS can exceed 1)
  cpc: number;
  cvr: number;
  cpa: number;
  roas: number;
  avgRank: number;
};
export type AdDailyPoint = { date: string; cost: number; revenue: number; clicks: number; conversions: number };
export type AdCampaignRow = AdKpis & { id: string; name: string; type: string | null; store: string };
export type AdsDashboard = { kpis: AdKpis; prevKpis: AdKpis; daily: AdDailyPoint[]; campaigns: AdCampaignRow[] };

const n = (v: unknown) => Number(v ?? 0);
const div = (a: number, b: number) => (b ? a / b : 0);

function derive(r: Record<string, unknown> | undefined): AdKpis {
  const impressions = n(r?.impressions);
  const clicks = n(r?.clicks);
  const cost = n(r?.cost);
  const conversions = n(r?.conversions);
  const revenue = n(r?.revenue);
  return {
    impressions,
    clicks,
    cost,
    conversions,
    revenue,
    ctr: div(clicks, impressions),
    cpc: div(cost, clicks),
    cvr: div(conversions, clicks),
    cpa: div(cost, conversions),
    roas: div(revenue, cost),
    avgRank: div(n(r?.rank_weighted), impressions),
  };
}

const SUMS = sql`coalesce(sum(impressions), 0)::float8 as impressions,
  coalesce(sum(clicks), 0)::float8 as clicks,
  coalesce(sum(cost), 0)::float8 as cost,
  coalesce(sum(conversions), 0)::float8 as conversions,
  coalesce(sum(conv_revenue), 0)::float8 as revenue,
  coalesce(sum(rank_weighted), 0)::float8 as rank_weighted`;

function where(r: DateRange, store: Store) {
  const s = store === 'all' ? sql`` : sql` and store = ${store}`;
  return sql`date >= ${r.from}::date and date <= ${r.to}::date${s}`;
}

export async function getAdKpis(db: Db, r: DateRange, store: Store): Promise<AdKpis> {
  const [row] = await rows(db, sql`select ${SUMS} from naver_ad_daily where ${where(r, store)}`);
  return derive(row);
}

export async function getAdsDashboard(db: Db, r: DateRange, prev: DateRange, store: Store): Promise<AdsDashboard> {
  const [kpis, prevKpis, daily, campaigns] = await Promise.all([
    getAdKpis(db, r, store),
    getAdKpis(db, prev, store),
    rows<Record<string, unknown>>(
      db,
      sql`select to_char(date, 'YYYY-MM-DD') as day, ${SUMS} from naver_ad_daily where ${where(r, store)} group by date`,
    ),
    rows<Record<string, unknown>>(
      db,
      sql`select campaign_id, max(campaign_name) as name, max(campaign_type) as type, max(store) as store, ${SUMS}
        from naver_ad_daily where ${where(r, store)}
        group by campaign_id order by cost desc, clicks desc`,
    ),
  ]);
  const byDay = new Map(daily.map((d) => [String(d.day), d]));
  return {
    kpis,
    prevKpis,
    daily: eachDay(r.from, r.to).map((date) => {
      const d = byDay.get(date);
      return { date, cost: n(d?.cost), revenue: n(d?.revenue), clicks: n(d?.clicks), conversions: n(d?.conversions) };
    }),
    campaigns: campaigns.map((c) => ({
      ...derive(c),
      id: String(c.campaign_id),
      name: String(c.name),
      type: c.type == null ? null : String(c.type),
      store: String(c.store),
    })),
  };
}
