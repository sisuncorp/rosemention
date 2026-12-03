import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { Store } from './dashboard';
import { eachDay, type DateRange } from './range';
import { rows } from './util';

/**
 * /ads 통합 성과: 검색광고(naver_ad_daily)와 성과형광고(naver_display_ad_daily)를 `kind` 로 구분한 한 벌의 행으로 합쳐
 * 몰·광고종류·캠페인유형 필터를 똑같이 적용한다. 비율은 합산한 뒤 나눈다(평균의 평균 금지).
 */
export type AdKind = 'search' | 'display';
export type AdTypeFilter = 'all' | AdKind;

export const AD_TYPES: Array<[AdTypeFilter, string]> = [
  ['all', '전체'],
  ['search', '검색광고'],
  ['display', '성과형광고'],
];
export const KIND_LABEL: Record<AdKind, string> = { search: '검색광고', display: '성과형광고' };

/** 캠페인 유형 옵션. search 값은 네이버 campaignTp 그대로, display 값은 목적(objective) 분류 키. */
export const SEARCH_CTYPES: Array<[string, string]> = [
  ['WEB_SITE', '파워링크'],
  ['BRAND_SEARCH', '브랜드검색'],
  ['SHOPPING', '쇼핑검색'],
  ['POWER_CONTENTS', '파워컨텐츠'],
  ['PLACE', '플레이스'],
];
export const DISPLAY_CTYPES: Array<[string, string]> = [
  ['conversion', '웹사이트 전환'],
  ['awareness', '인지도 및 트래픽'],
  ['advoost', 'ADVoost 쇼핑'],
  ['other', '기타'],
];
export const OTHER_CTYPE = 'other';

export function parseAdType(v: string | undefined): AdTypeFilter {
  return v === 'search' || v === 'display' ? v : 'all';
}

/** 성과형 광고 목적 문자열 → 분류 키. 공백·대소문자 차이를 허용하고 모르는 값은 'other'. */
export function displayCtype(objective: string | null | undefined): string {
  const s = (objective ?? '').toLowerCase().replace(/\s+/g, '');
  if (s.includes('advoost')) return 'advoost';
  if (s.includes('웹사이트') && s.includes('전환')) return 'conversion';
  if (s.includes('인지도') || s.includes('트래픽')) return 'awareness';
  return 'other';
}
export function searchCtype(type: string | null | undefined): string {
  return SEARCH_CTYPES.some(([k]) => k === type) ? (type as string) : OTHER_CTYPE;
}
export function ctypeOptions(type: AdTypeFilter): Array<[string, string]> {
  return type === 'search' ? SEARCH_CTYPES : type === 'display' ? DISPLAY_CTYPES : [];
}
export function ctypeLabel(kind: AdKind, ctype: string): string {
  return (kind === 'search' ? SEARCH_CTYPES : DISPLAY_CTYPES).find(([k]) => k === ctype)?.[1] ?? '기타';
}
/** `ctype` URL 값 검증: 광고 종류가 전체이거나 옵션에 없는 값이면 'all'. */
export function parseCtype(type: AdTypeFilter, v: string | undefined): string {
  return v && ctypeOptions(type).some(([k]) => k === v) ? v : 'all';
}

export type AdFilters = { store: Store; type: AdTypeFilter; ctype: string };

/** 일별·캠페인별 원시 행(두 테이블 공통 모양). */
export type AdRawRow = {
  kind: AdKind;
  date: string;
  campaignId: string;
  name: string;
  ctype: string;
  store: string;
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  convRevenue: number;
  purchases: number;
  purchaseRevenue: number;
  cartAdds: number;
};

type Sums = Pick<AdRawRow, 'impressions' | 'clicks' | 'cost' | 'conversions' | 'convRevenue' | 'purchases' | 'purchaseRevenue' | 'cartAdds'>;
export type AdTotals = Sums & { ctr: number; cpc: number; cpm: number; cvr: number; cpa: number; roas: number; purchaseRoas: number };
export type AdPerfRow = AdTotals & { id: string; kind: AdKind; ctype: string; ctypeLabel: string; name: string; store: string };
export type AdDaily = { date: string; cost: number; convRevenue: number; purchaseRevenue: number; clicks: number; impressions: number };
export type AdAvailability = { kinds: Record<AdKind, boolean>; ctypes: Record<string, boolean> };
export type AdPerformance = { totals: AdTotals; prevTotals: AdTotals; daily: AdDaily[]; campaigns: AdPerfRow[]; availability: AdAvailability };

const div = (a: number, b: number) => (b ? a / b : 0);
const SUM_KEYS = ['impressions', 'clicks', 'cost', 'conversions', 'convRevenue', 'purchases', 'purchaseRevenue', 'cartAdds'] as const;

const zero = (): Sums => ({ impressions: 0, clicks: 0, cost: 0, conversions: 0, convRevenue: 0, purchases: 0, purchaseRevenue: 0, cartAdds: 0 });
function add(into: Sums, r: Sums) {
  for (const k of SUM_KEYS) into[k] += r[k];
}
export function derive(s: Sums): AdTotals {
  return {
    ...s,
    ctr: div(s.clicks, s.impressions),
    cpc: div(s.cost, s.clicks),
    cpm: div(s.cost, s.impressions) * 1000,
    cvr: div(s.conversions, s.clicks),
    cpa: div(s.cost, s.conversions),
    roas: div(s.convRevenue, s.cost),
    purchaseRoas: div(s.purchaseRevenue, s.cost),
  };
}

const inStore = (r: AdRawRow, store: Store) => store === 'all' || r.store === store;
const matches = (r: AdRawRow, f: AdFilters) =>
  inStore(r, f.store) && (f.type === 'all' || r.kind === f.type) && (f.type === 'all' || f.ctype === 'all' || r.ctype === f.ctype);

/** 순수 집계: 원시 행 → 필터 적용한 합계·일별·캠페인별·옵션 활성 여부. */
export function aggregateAds(all: AdRawRow[], f: AdFilters, r: DateRange, prev: DateRange): AdPerformance {
  const inR = (x: AdRawRow, d: DateRange) => x.date >= d.from && x.date <= d.to;
  const cur = all.filter((x) => inR(x, r));
  const sel = cur.filter((x) => matches(x, f));
  const tot = zero();
  const ptot = zero();
  const byDay = new Map<string, AdDaily>();
  const byCamp = new Map<string, Sums & { row: AdRawRow }>();
  for (const x of sel) {
    add(tot, x);
    const d = byDay.get(x.date) ?? { date: x.date, cost: 0, convRevenue: 0, purchaseRevenue: 0, clicks: 0, impressions: 0 };
    d.cost += x.cost;
    d.convRevenue += x.convRevenue;
    d.purchaseRevenue += x.purchaseRevenue;
    d.clicks += x.clicks;
    d.impressions += x.impressions;
    byDay.set(x.date, d);
    const key = `${x.kind}|${x.campaignId}`;
    const c = byCamp.get(key) ?? { ...zero(), row: x };
    add(c, x);
    c.row = x;
    byCamp.set(key, c);
  }
  for (const x of all) if (inR(x, prev) && matches(x, f)) add(ptot, x);

  // 옵션 활성 여부: 몰 필터만 적용한 기간 내 데이터 유무. 캠페인 유형은 선택한 광고 종류 안에서만 따진다.
  const inStoreRows = cur.filter((x) => inStore(x, f.store));
  const kinds = { search: inStoreRows.some((x) => x.kind === 'search'), display: inStoreRows.some((x) => x.kind === 'display') };
  const ctypes: Record<string, boolean> = {};
  if (f.type !== 'all') for (const x of inStoreRows) if (x.kind === f.type) ctypes[x.ctype] = true;

  const campaigns: AdPerfRow[] = [...byCamp.values()]
    .map((c) => ({
      ...derive(c),
      id: `${c.row.kind}|${c.row.campaignId}`,
      kind: c.row.kind,
      ctype: c.row.ctype,
      ctypeLabel: ctypeLabel(c.row.kind, c.row.ctype),
      name: c.row.name,
      store: c.row.store,
    }))
    .sort((a, b) => b.cost - a.cost || b.clicks - a.clicks);
  return {
    totals: derive(tot),
    prevTotals: derive(ptot),
    daily: eachDay(r.from, r.to).map((date) => byDay.get(date) ?? { date, cost: 0, convRevenue: 0, purchaseRevenue: 0, clicks: 0, impressions: 0 }),
    campaigns,
    availability: { kinds, ctypes },
  };
}

const n = (v: unknown) => Number(v ?? 0);

/** 두 테이블에서 이전 기간 시작 ~ 현재 기간 끝의 일별·캠페인별 행을 읽는다. */
export async function fetchAdRows(db: Db, from: string, to: string): Promise<AdRawRow[]> {
  const cols = sql`to_char(date, 'YYYY-MM-DD') as day, campaign_id, campaign_name, store,
    impressions::float8 as impressions, clicks::float8 as clicks, cost::float8 as cost, conversions::float8 as conversions,
    conv_revenue::float8 as conv_revenue, purchases::float8 as purchases, purchase_revenue::float8 as purchase_revenue,
    cart_adds::float8 as cart_adds`;
  const range = sql`date >= ${from}::date and date <= ${to}::date`;
  const [search, display] = await Promise.all([
    rows<Record<string, unknown>>(db, sql`select ${cols}, campaign_type as ctype from naver_ad_daily where ${range}`),
    rows<Record<string, unknown>>(db, sql`select ${cols}, objective as ctype from naver_display_ad_daily where ${range}`),
  ]);
  const map = (kind: AdKind) => (d: Record<string, unknown>): AdRawRow => ({
    kind,
    date: String(d.day),
    campaignId: String(d.campaign_id),
    name: String(d.campaign_name),
    ctype: kind === 'search' ? searchCtype(d.ctype as string | null) : displayCtype(d.ctype as string | null),
    store: String(d.store),
    impressions: n(d.impressions),
    clicks: n(d.clicks),
    cost: n(d.cost),
    conversions: n(d.conversions),
    convRevenue: n(d.conv_revenue),
    purchases: n(d.purchases),
    purchaseRevenue: n(d.purchase_revenue),
    cartAdds: n(d.cart_adds),
  });
  return [...search.map(map('search')), ...display.map(map('display'))];
}

export async function getAdPerformance(db: Db, r: DateRange, prev: DateRange, f: AdFilters): Promise<AdPerformance> {
  const from = prev.from < r.from ? prev.from : r.from;
  return aggregateAds(await fetchAdRows(db, from, r.to), f, r, prev);
}
