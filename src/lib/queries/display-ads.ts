import { createHash } from 'node:crypto';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { naverDisplayAdDaily } from '@/db/schema';
import { checkNumber, MAX_STR, maxReportDate, parseDisplayCsv, parseKrDate, type DisplayAdRow, type ParseError } from '@/lib/ads/display-csv';
import type { Store } from './dashboard';
import { eachDay, type DateRange } from './range';
import { rows } from './util';

const t = naverDisplayAdDaily;
const n = (v: unknown) => Number(v ?? 0);
const div = (a: number, b: number) => (b ? a / b : 0);
const CHUNK = 500;

// ---- upload -------------------------------------------------------------------------------------

export type UploadPreview = {
  rowCount: number;
  dateFrom: string;
  dateTo: string;
  campaigns: { id: string; name: string; rows: number; cost: number }[];
  totals: { cost: number; impressions: number; clicks: number; conversions: number; convRevenue: number; purchaseRevenue: number };
  overwriteCount: number;
  /** first few rows that replace existing data */
  overwrites: { date: string; campaignId: string; name: string; oldCost: number; newCost: number; oldSource: string }[];
  errors: ParseError[];
};
export type PreviewResult = { ok: true; preview: UploadPreview } | { ok: false; error: string };

async function existingFor(db: Db, list: DisplayAdRow[]) {
  const from = list.reduce((m, r) => (r.date < m ? r.date : m), list[0].date);
  const to = list.reduce((m, r) => (r.date > m ? r.date : m), list[0].date);
  const found = await db
    .select({ date: t.date, campaignId: t.campaignId, cost: t.cost, source: t.source })
    .from(t)
    .where(and(gte(t.date, from), lte(t.date, to)));
  return new Map(found.map((e) => [`${e.date}|${e.campaignId}`, e]));
}

export async function previewUpload(db: Db, text: string, today: string): Promise<PreviewResult> {
  const parsed = parseDisplayCsv(text, today);
  if (!parsed.ok) return parsed;
  const { rows: list, errors } = parsed;
  if (!list.length) {
    return { ok: false, error: errors.length ? `저장할 수 있는 행이 없습니다. (${errors[0].message})` : '저장할 수 있는 행이 없습니다.' };
  }
  const existing = await existingFor(db, list);
  const byCampaign = new Map<string, { id: string; name: string; rows: number; cost: number }>();
  const totals = { cost: 0, impressions: 0, clicks: 0, conversions: 0, convRevenue: 0, purchaseRevenue: 0 };
  const overwrites: UploadPreview['overwrites'] = [];
  let overwriteCount = 0;
  for (const r of list) {
    const c = byCampaign.get(r.campaignId) ?? { id: r.campaignId, name: r.campaignName, rows: 0, cost: 0 };
    c.rows++;
    c.cost += r.cost;
    byCampaign.set(r.campaignId, c);
    totals.cost += r.cost;
    totals.impressions += r.impressions;
    totals.clicks += r.clicks;
    totals.conversions += r.conversions;
    totals.convRevenue += r.convRevenue;
    totals.purchaseRevenue += r.purchaseRevenue;
    const old = existing.get(`${r.date}|${r.campaignId}`);
    if (old) {
      overwriteCount++;
      if (overwrites.length < 20) {
        overwrites.push({ date: r.date, campaignId: r.campaignId, name: r.campaignName, oldCost: n(old.cost), newCost: r.cost, oldSource: old.source });
      }
    }
  }
  const dates = list.map((r) => r.date).sort();
  return {
    ok: true,
    preview: {
      rowCount: list.length,
      dateFrom: dates[0],
      dateTo: dates[dates.length - 1],
      campaigns: [...byCampaign.values()].sort((a, b) => b.cost - a.cost),
      totals,
      overwriteCount,
      overwrites,
      errors,
    },
  };
}

const toDb = (r: DisplayAdRow, source: 'upload' | 'manual', adminId: number | null) => ({
  date: r.date,
  campaignId: r.campaignId,
  campaignName: r.campaignName,
  objective: r.objective,
  store: 'smartstore',
  impressions: r.impressions,
  clicks: r.clicks,
  cost: String(r.cost),
  conversions: String(r.conversions),
  purchases: r.purchases,
  cartAdds: r.cartAdds,
  convRevenue: String(r.convRevenue),
  purchaseRevenue: String(r.purchaseRevenue),
  source,
  updatedBy: adminId,
  updatedAt: new Date(),
});

export type SaveUploadResult =
  | { ok: true; saved: number; overwritten: number; dateFrom: string; dateTo: string; campaigns: number }
  | { ok: false; error: string };

/** Re-parses the text server-side; refuses to save when the file has errors. Same date + campaign_id overwrites. */
export async function saveUpload(db: Db, text: string, adminId: number, today: string): Promise<SaveUploadResult> {
  const parsed = parseDisplayCsv(text, today);
  if (!parsed.ok) return parsed;
  if (parsed.errors.length) {
    return { ok: false, error: `오류가 있는 행이 ${parsed.errors.length}개 있어 저장하지 않았습니다. 파일을 고친 뒤 다시 올려주세요.` };
  }
  const list = parsed.rows;
  if (!list.length) return { ok: false, error: '저장할 수 있는 행이 없습니다.' };
  const existing = await existingFor(db, list);
  const overwritten = list.filter((r) => existing.has(`${r.date}|${r.campaignId}`)).length;
  await db.transaction(async (tx) => {
    for (let i = 0; i < list.length; i += CHUNK) {
      await tx
        .insert(t)
        .values(list.slice(i, i + CHUNK).map((r) => toDb(r, 'upload', adminId)))
        .onConflictDoUpdate({
          target: [t.date, t.campaignId],
          set: {
            campaignName: sql`excluded.campaign_name`,
            objective: sql`excluded.objective`,
            store: sql`excluded.store`,
            impressions: sql`excluded.impressions`,
            clicks: sql`excluded.clicks`,
            cost: sql`excluded.cost`,
            conversions: sql`excluded.conversions`,
            purchases: sql`excluded.purchases`,
            cartAdds: sql`excluded.cart_adds`,
            convRevenue: sql`excluded.conv_revenue`,
            purchaseRevenue: sql`excluded.purchase_revenue`,
            source: sql`excluded.source`,
            updatedBy: sql`excluded.updated_by`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  });
  const dates = list.map((r) => r.date).sort();
  return {
    ok: true,
    saved: list.length,
    overwritten,
    dateFrom: dates[0],
    dateTo: dates[dates.length - 1],
    campaigns: new Set(list.map((r) => r.campaignId)).size,
  };
}

// ---- manual entry -------------------------------------------------------------------------------

const money = z.coerce.number({ error: '숫자를 입력해 주세요.' });

export const ManualInputSchema = z.object({
  /** set when editing an existing row (date + campaign id are then locked) */
  editing: z.boolean().default(false),
  date: z.string().trim(),
  campaignName: z.string().trim().min(1, '캠페인 이름을 입력해 주세요.').max(MAX_STR, '캠페인 이름이 너무 깁니다.'),
  campaignId: z.string().trim().max(MAX_STR, '캠페인 ID가 너무 깁니다.').default(''),
  cost: money,
  impressions: money,
  clicks: money,
  conversions: money,
  convRevenue: money,
  purchaseRevenue: money,
});
export type ManualInput = z.input<typeof ManualInputSchema>;

/** `manual-<slug>` from the campaign name (letters/digits of any script); hash fallback for symbol-only names. */
export function manualCampaignId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `manual-${slug || createHash('sha1').update(name).digest('hex').slice(0, 8)}`;
}

export type MutateResult = { ok: true } | { ok: false; error: string };

export async function saveManual(db: Db, input: unknown, adminId: number, today: string): Promise<MutateResult> {
  const p = ManualInputSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? '입력값을 확인해 주세요.' };
  const v = p.data;
  const date = parseKrDate(v.date);
  if (!date) return { ok: false, error: '날짜를 확인해 주세요.' };
  if (date > maxReportDate(today)) return { ok: false, error: '미래 날짜는 입력할 수 없습니다.' };
  const fields = [
    ['cost', v.cost, 'money', '비용'],
    ['impressions', v.impressions, 'int', '노출'],
    ['clicks', v.clicks, 'int', '클릭'],
    ['conversions', v.conversions, 'dec', '전환'],
    ['convRevenue', v.convRevenue, 'money', '전환매출'],
    ['purchaseRevenue', v.purchaseRevenue, 'money', '구매완료 매출'],
  ] as const;
  const val: Record<string, number> = {};
  for (const [key, value, kind, label] of fields) {
    if (!Number.isFinite(value) || value < 0) return { ok: false, error: `${label}: 0 이상의 숫자를 입력해 주세요.` };
    const c = checkNumber(value, { kind }, label);
    if ('error' in c) return { ok: false, error: c.error };
    val[key] = c.value;
  }
  const campaignId = v.campaignId || manualCampaignId(v.campaignName);
  const [old] = await db.select().from(t).where(and(eq(t.date, date), eq(t.campaignId, campaignId)));
  if (!v.editing && old) return { ok: false, error: '같은 날짜·캠페인 ID의 행이 이미 있습니다. 목록에서 수정해 주세요.' };
  if (v.editing && !old) return { ok: false, error: '수정할 행을 찾을 수 없습니다.' };
  const row: DisplayAdRow = {
    date,
    campaignId,
    campaignName: v.campaignName,
    objective: old?.objective ?? null,
    impressions: val.impressions,
    clicks: val.clicks,
    cost: val.cost,
    conversions: val.conversions,
    purchases: old?.purchases ?? 0,
    cartAdds: old?.cartAdds ?? 0,
    convRevenue: val.convRevenue,
    purchaseRevenue: val.purchaseRevenue,
  };
  const values = toDb(row, 'manual', adminId);
  if (old) {
    const set: Partial<typeof values> = { ...values };
    delete set.date;
    delete set.campaignId;
    await db.update(t).set(set).where(and(eq(t.date, date), eq(t.campaignId, campaignId)));
  } else {
    await db.insert(t).values(values);
  }
  return { ok: true };
}

export async function deleteRow(db: Db, dateRaw: string, campaignId: string): Promise<MutateResult> {
  const date = parseKrDate(dateRaw);
  if (!date || !campaignId) return { ok: false, error: '삭제할 행을 확인해 주세요.' };
  const gone = await db.delete(t).where(and(eq(t.date, date), eq(t.campaignId, campaignId))).returning({ d: t.date });
  return gone.length ? { ok: true } : { ok: false, error: '이미 삭제되었거나 없는 행입니다.' };
}

// ---- reads --------------------------------------------------------------------------------------

export type DisplayTotals = {
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  purchases: number;
  convRevenue: number;
  purchaseRevenue: number;
  ctr: number;
  cpc: number;
  roas: number;
};
export type DisplayCampaignRow = DisplayTotals & { id: string; name: string; objective: string | null };
export type DisplayDailyTotal = { date: string; cost: number; impressions: number; clicks: number; conversions: number; convRevenue: number };
export type DisplayDetailRow = {
  date: string;
  campaignId: string;
  campaignName: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  purchases: number;
  convRevenue: number;
  purchaseRevenue: number;
  source: string;
};
export type DisplayAds = { totals: DisplayTotals; campaigns: DisplayCampaignRow[]; daily: DisplayDailyTotal[]; details: DisplayDetailRow[] };

const SUMS = sql`coalesce(sum(impressions), 0)::float8 as impressions,
  coalesce(sum(clicks), 0)::float8 as clicks,
  coalesce(sum(cost), 0)::float8 as cost,
  coalesce(sum(conversions), 0)::float8 as conversions,
  coalesce(sum(purchases), 0)::float8 as purchases,
  coalesce(sum(conv_revenue), 0)::float8 as conv_revenue,
  coalesce(sum(purchase_revenue), 0)::float8 as purchase_revenue`;

function derive(r: Record<string, unknown> | undefined): DisplayTotals {
  const impressions = n(r?.impressions);
  const clicks = n(r?.clicks);
  const cost = n(r?.cost);
  const convRevenue = n(r?.conv_revenue);
  return {
    impressions,
    clicks,
    cost,
    conversions: n(r?.conversions),
    purchases: n(r?.purchases),
    convRevenue,
    purchaseRevenue: n(r?.purchase_revenue),
    ctr: div(clicks, impressions),
    cpc: div(cost, clicks),
    roas: div(convRevenue, cost),
  };
}

function where(r: DateRange, store: Store) {
  const s = store === 'all' ? sql`` : sql` and store = ${store}`;
  return sql`date >= ${r.from}::date and date <= ${r.to}::date${s}`;
}

export async function getDisplayTotals(db: Db, r: DateRange, store: Store): Promise<DisplayTotals> {
  const [row] = await rows(db, sql`select ${SUMS} from naver_display_ad_daily where ${where(r, store)}`);
  return derive(row);
}

export async function getDisplayAds(db: Db, r: DateRange, store: Store): Promise<DisplayAds> {
  const [totals, campaigns, daily, details] = await Promise.all([
    getDisplayTotals(db, r, store),
    rows<Record<string, unknown>>(
      db,
      sql`select campaign_id, max(campaign_name) as name, max(objective) as objective, ${SUMS}
        from naver_display_ad_daily where ${where(r, store)}
        group by campaign_id order by cost desc, clicks desc`,
    ),
    rows<Record<string, unknown>>(
      db,
      sql`select to_char(date, 'YYYY-MM-DD') as day, ${SUMS} from naver_display_ad_daily where ${where(r, store)} group by date`,
    ),
    getDisplayDetails(db, r, store),
  ]);
  const byDay = new Map(daily.map((d) => [String(d.day), d]));
  return {
    totals,
    campaigns: campaigns.map((c) => ({ ...derive(c), id: String(c.campaign_id), name: String(c.name), objective: c.objective == null ? null : String(c.objective) })),
    daily: eachDay(r.from, r.to)
      .map((date) => {
        const d = byDay.get(date);
        return d ? { date, cost: n(d.cost), impressions: n(d.impressions), clicks: n(d.clicks), conversions: n(d.conversions), convRevenue: n(d.conv_revenue) } : null;
      })
      .filter((x): x is DisplayDailyTotal => x !== null)
      .reverse(),
    details,
  };
}

/** 일별 입력 내역(최근 1,000행) — 관리 섹션용. */
export async function getDisplayDetails(db: Db, r: DateRange, store: Store): Promise<DisplayDetailRow[]> {
  const details = await rows<Record<string, unknown>>(
    db,
    sql`select to_char(date, 'YYYY-MM-DD') as day, campaign_id, campaign_name, cost::float8 as cost, impressions, clicks,
        conversions::float8 as conversions, purchases, conv_revenue::float8 as conv_revenue,
        purchase_revenue::float8 as purchase_revenue, source
      from naver_display_ad_daily where ${where(r, store)} order by date desc, cost desc, campaign_id limit 1000`,
  );
  return details.map((d) => ({
    date: String(d.day),
    campaignId: String(d.campaign_id),
    campaignName: String(d.campaign_name),
    cost: n(d.cost),
    impressions: n(d.impressions),
    clicks: n(d.clicks),
    conversions: n(d.conversions),
    purchases: n(d.purchases),
    convRevenue: n(d.conv_revenue),
    purchaseRevenue: n(d.purchase_revenue),
    source: String(d.source),
  }));
}

/** Search + display ad spend/revenue, for the 총 광고비 / ROAS cards. */
export function combineAdTotals(search: { cost: number; revenue: number }, display: { cost: number; convRevenue: number }) {
  const cost = search.cost + display.cost;
  const revenue = search.revenue + display.convRevenue;
  return { searchCost: search.cost, displayCost: display.cost, cost, revenue, roas: div(revenue, cost) };
}
