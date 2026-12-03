import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { TIMEZONE } from '@/lib/config';
import { vendorFilterSql, type VendorMode } from '@/lib/naver/vendor';
import { getTopProducts, type ProductRow } from './products';
import { eachDay, inRange, type DateRange } from './range';
import { rows } from './util';

export type Attribution = 'last' | 'first';
export type Store = 'all' | 'cafe24' | 'smartstore' | 'coupang';
export const STORES: Array<[Store, string]> = [
  ['all', '전체'],
  ['cafe24', '자사몰'],
  ['smartstore', '스마트스토어'],
  ['coupang', '쿠팡'],
];
export function parseStore(v: string | undefined): Store {
  return v === 'cafe24' || v === 'smartstore' || v === 'coupang' ? v : 'all';
}

export type Kpis = {
  visitors: number;
  sessions: number;
  pageviews: number;
  orders: number;
  revenue: number;
  purchaseSessions: number;
  conversionRate: number; // 0..1
};

export type DailyPoint = { date: string; orders: number; revenue: number; cafe24Revenue: number; smartstoreRevenue: number; coupangRevenue: number };
export type Sales = { orders: number; revenue: number };
/** Revenue/orders per store; `kpis.revenue`/`kpis.orders` hold the selected store's figures. */
export type StoreSales = { cafe24: Sales; smartstore: Sales; coupang: Sales };
/** Cafe24-API orders the tracker never saw, added to 자사몰 sales: Kakao/Naver Pay, and auto-payment (정기결제). */
export type Supplement = { easypay: Sales; subscription: Sales };
export type FunnelStep = { key: string; label: string; sessions: number; stepRate: number | null; dropOff: number | null };
export type ChannelRow = { channel: string; sessions: number; orders: number; revenue: number; conversionRate: number };
export type InappRow = { inapp: string | null; sessions: number };
export type CampaignRow = { name: string; sessions: number; orders: number; revenue: number };
export type DeviceRow = { device: string; sessions: number };
export type RegionRow = { region: string; sessions: number };

/** 스마트스토어 매출 분리: total=전체, excl=벤더 제외, vendor=total-excl (벤더 규칙은 lib/naver/vendor). */
export type SmartstoreSplit = { total: Sales; excl: Sales; vendor: Sales };

export type Dashboard = {
  store: Store;
  vendorMode: VendorMode;
  /** 스마트스토어 총매출/벤더 제외/벤더 (현재·직전 기간). `sales.smartstore`는 vendorMode를 반영. */
  ssSplit: SmartstoreSplit;
  prevSsSplit: SmartstoreSplit;
  kpis: Kpis;
  prevKpis: Kpis;
  sales: StoreSales;
  /** Included in `sales.cafe24` (and in kpis when the store filter covers 자사몰). */
  supplement: Supplement;
  daily: DailyPoint[];
  funnel: FunnelStep[];
  channels: ChannelRow[];
  inapp: InappRow[];
  products: ProductRow[];
  campaigns: CampaignRow[];
  links: CampaignRow[];
  devices: DeviceRow[];
  regions: RegionRow[];
};

const n = (v: unknown) => Number(v ?? 0);

export async function getKpis(db: Db, r: DateRange): Promise<Kpis> {
  const [row] = await rows<Record<string, unknown>>(
    db,
    sql`select
        count(distinct visitor_id)::int as visitors,
        count(distinct session_id)::int as sessions,
        (count(*) filter (where event_type = 'page_view'))::int as pageviews,
        (count(*) filter (where event_type = 'purchase'))::int as orders,
        coalesce(sum((props->>'revenue')::numeric) filter (where event_type = 'purchase'), 0)::float8 as revenue,
        (count(distinct session_id) filter (where event_type = 'purchase'))::int as purchase_sessions
      from events where ${inRange('received_at', r)}`,
  );
  const sessions = n(row?.sessions);
  const purchaseSessions = n(row?.purchase_sessions);
  return {
    visitors: n(row?.visitors),
    sessions,
    pageviews: n(row?.pageviews),
    orders: n(row?.orders),
    revenue: n(row?.revenue),
    purchaseSessions,
    conversionRate: sessions > 0 ? purchaseSessions / sessions : 0,
  };
}

/**
 * Smartstore sales per KST payment day: product payment amounts plus each delivery package's fee
 * once (the fee is repeated on every product order of a bundle). Cancellations are not deducted,
 * matching the Cafe24 purchase-event revenue.
 */
export async function getSmartstoreDaily(db: Db, r: DateRange, vendor: VendorMode = 'include'): Promise<Map<string, Sales>> {
  const data = await rows<{ day: string; orders: number; revenue: number }>(
    db,
    sql`with po as (
        select order_id, package_number, payment_date, payment_amount, delivery_fee
        from smartstore_product_orders where ${inRange('payment_date', r)} and ${vendorFilterSql(vendor)}
      ), pk as (
        select order_id, max(delivery_fee) as fee, min(payment_date) as payment_date
        from po group by order_id, coalesce(package_number, '')
      )
      select to_char((payment_date at time zone ${TIMEZONE})::date, 'YYYY-MM-DD') as day,
        count(distinct order_id)::int as orders,
        coalesce(sum(amount), 0)::float8 as revenue
      from (
        select order_id, payment_date, payment_amount as amount from po
        union all
        select order_id, payment_date, fee from pk
      ) x
      group by 1`,
  );
  return new Map(data.map((d) => [d.day, { orders: n(d.orders), revenue: n(d.revenue) }]));
}

/**
 * Coupang sales per KST order day. Revenue = sum of item revenue (orderPrice - discountPrice, 0 when canceled)
 * plus shipping (stored on the first item of each shipment box, so a plain sum counts it once per box).
 * Rows marked 'MISSING' (vanished from a re-pulled day: canceled before shipping) are excluded. Orders = distinct orderId.
 */
export async function getCoupangDaily(db: Db, r: DateRange): Promise<Map<string, Sales>> {
  const data = await rows<{ day: string; orders: number; revenue: number }>(
    db,
    sql`select to_char((ordered_at at time zone ${TIMEZONE})::date, 'YYYY-MM-DD') as day,
        count(distinct order_id)::int as orders,
        coalesce(sum(revenue + shipping_price), 0)::float8 as revenue
      from coupang_order_items
      where status is distinct from 'MISSING' and ${inRange('ordered_at', r)}
      group by 1`,
  );
  return new Map(data.map((d) => [d.day, { orders: n(d.orders), revenue: n(d.revenue) }]));
}

function sumSales(m: Map<string, Sales>): Sales {
  let orders = 0;
  let revenue = 0;
  for (const v of m.values()) {
    orders += v.orders;
    revenue += v.revenue;
  }
  return { orders, revenue };
}

function pickSales(store: Store, s: StoreSales): Sales {
  if (store === 'cafe24') return s.cafe24;
  if (store === 'smartstore') return s.smartstore;
  if (store === 'coupang') return s.coupang;
  return {
    orders: s.cafe24.orders + s.smartstore.orders + s.coupang.orders,
    revenue: s.cafe24.revenue + s.smartstore.revenue + s.coupang.revenue,
  };
}

/**
 * Cafe24 order-API orders whose order id never reached the tracker as a purchase event, per KST order
 * day: auto-payment (정기결제) orders, and Kakao Pay / Naver Pay orders (an auto-payment order paid by
 * an easy-pay counts once, as auto-payment). Same basis as tracker revenue (paid amount, no cancel deduction).
 */
export async function getSupplementDaily(db: Db, r: DateRange): Promise<Map<string, Supplement>> {
  const data = await rows<{ day: string; kind: 'easypay' | 'subscription'; orders: number; revenue: number }>(
    db,
    sql`select to_char((c.order_date at time zone ${TIMEZONE})::date, 'YYYY-MM-DD') as day,
        case when c.subscription then 'subscription' else 'easypay' end as kind,
        count(*)::int as orders,
        coalesce(sum(c.payment_amount), 0)::float8 as revenue
      from cafe24_orders c
      where (c.subscription or c.easypay is not null) and ${inRange('c.order_date', r)}
        and not exists (
          select 1 from events e where e.event_type = 'purchase' and e.props->>'order_id' = c.order_id
        )
      group by 1, 2`,
  );
  const out = new Map<string, Supplement>();
  for (const d of data) {
    const cur = out.get(d.day) ?? emptySupplement();
    cur[d.kind] = { orders: n(d.orders), revenue: n(d.revenue) };
    out.set(d.day, cur);
  }
  return out;
}

const emptySupplement = (): Supplement => ({ easypay: { orders: 0, revenue: 0 }, subscription: { orders: 0, revenue: 0 } });

function sumSupplement(m: Map<string, Supplement>): Supplement {
  const t = emptySupplement();
  for (const v of m.values()) {
    for (const k of ['easypay', 'subscription'] as const) {
      t[k].orders += v[k].orders;
      t[k].revenue += v[k].revenue;
    }
  }
  return t;
}

const supplementSales = (s: Supplement | undefined): Sales => ({
  orders: (s?.easypay.orders ?? 0) + (s?.subscription.orders ?? 0),
  revenue: (s?.easypay.revenue ?? 0) + (s?.subscription.revenue ?? 0),
});

export async function getDailySeries(db: Db, r: DateRange, store: Store = 'cafe24', vendor: VendorMode = 'include'): Promise<DailyPoint[]> {
  const withCafe24 = store === 'all' || store === 'cafe24';
  const withSs = store === 'all' || store === 'smartstore';
  const withCp = store === 'all' || store === 'coupang';
  const [data, ep, ss, cp] = await Promise.all([
    withCafe24 ? getCafe24Daily(db, r) : new Map<string, Sales>(),
    withCafe24 ? getSupplementDaily(db, r) : new Map<string, Supplement>(),
    withSs ? getSmartstoreDaily(db, r, vendor) : new Map<string, Sales>(),
    withCp ? getCoupangDaily(db, r) : new Map<string, Sales>(),
  ]);
  return eachDay(r.from, r.to).map((date) => {
    const c = data.get(date);
    const e = supplementSales(ep.get(date));
    const s = ss.get(date);
    const k = cp.get(date);
    const sales: StoreSales = {
      cafe24: { orders: n(c?.orders) + e.orders, revenue: n(c?.revenue) + e.revenue },
      smartstore: { orders: n(s?.orders), revenue: n(s?.revenue) },
      coupang: { orders: n(k?.orders), revenue: n(k?.revenue) },
    };
    const sel = pickSales(store, sales);
    return {
      date,
      orders: sel.orders,
      revenue: sel.revenue,
      cafe24Revenue: withCafe24 ? sales.cafe24.revenue : 0,
      smartstoreRevenue: withSs ? sales.smartstore.revenue : 0,
      coupangRevenue: withCp ? sales.coupang.revenue : 0,
    };
  });
}

async function getCafe24Daily(db: Db, r: DateRange): Promise<Map<string, { orders: number; revenue: number }>> {
  const data = await rows<{ day: string; orders: number; revenue: number }>(
    db,
    sql`select to_char((received_at at time zone ${TIMEZONE})::date, 'YYYY-MM-DD') as day,
        count(*)::int as orders,
        coalesce(sum((props->>'revenue')::numeric), 0)::float8 as revenue
      from events where event_type = 'purchase' and ${inRange('received_at', r)}
      group by 1`,
  );
  return new Map(data.map((d) => [d.day, d]));
}

const FUNNEL: Array<[string, string, string]> = [
  ['product_view', '상품조회', 'product_view'],
  ['add_to_cart', '장바구니', 'add_to_cart'],
  ['begin_checkout', '주문서', 'begin_checkout'],
  ['purchase', '주문완료', 'purchase'],
];

/** Distinct sessions that reached each step (not required to be strictly sequential). */
export async function getFunnel(db: Db, r: DateRange): Promise<FunnelStep[]> {
  const data = await rows<{ event_type: string; sessions: number }>(
    db,
    sql`select event_type, count(distinct session_id)::int as sessions
      from events
      where event_type in ('product_view','add_to_cart','begin_checkout','purchase') and ${inRange('received_at', r)}
      group by event_type`,
  );
  const map = new Map(data.map((d) => [d.event_type, n(d.sessions)]));
  return FUNNEL.map(([key, label], i) => {
    const count = map.get(key) ?? 0;
    const prev = i === 0 ? null : (map.get(FUNNEL[i - 1][0]) ?? 0);
    const stepRate = prev === null ? null : prev > 0 ? count / prev : 0;
    return { key, label, sessions: count, stepRate, dropOff: stepRate === null ? null : 1 - stepRate };
  });
}

/** Per-session aggregate over raw events in range, reused by channel/inapp/campaign queries. */
function perSession(r: DateRange) {
  return sql`select session_id, max(visitor_id) as visitor_id,
      (count(*) filter (where event_type = 'purchase'))::int as orders,
      coalesce(sum((props->>'revenue')::numeric) filter (where event_type = 'purchase'), 0) as revenue
    from events where ${inRange('received_at', r)} group by session_id`;
}

export async function getChannels(db: Db, r: DateRange, attr: Attribution): Promise<ChannelRow[]> {
  const join =
    attr === 'first'
      ? sql`left join visitors v on v.visitor_id = ps.visitor_id`
      : sql`left join sessions s on s.session_id = ps.session_id`;
  const col = attr === 'first' ? sql`v.first_channel` : sql`s.channel`;
  const data = await rows<Record<string, unknown>>(
    db,
    sql`with ps as (${perSession(r)})
      select coalesce(${col}, '(미분류)') as channel,
        count(*)::int as sessions,
        coalesce(sum(ps.orders), 0)::int as orders,
        coalesce(sum(ps.revenue), 0)::float8 as revenue,
        (count(*) filter (where ps.orders > 0))::int as purchase_sessions
      from ps ${join}
      group by 1
      order by revenue desc, sessions desc`,
  );
  return data.map((d) => ({
    channel: String(d.channel),
    sessions: n(d.sessions),
    orders: n(d.orders),
    revenue: n(d.revenue),
    conversionRate: n(d.sessions) > 0 ? n(d.purchase_sessions) / n(d.sessions) : 0,
  }));
}

export async function getInappShare(db: Db, r: DateRange, attr: Attribution): Promise<InappRow[]> {
  const join =
    attr === 'first'
      ? sql`left join visitors v on v.visitor_id = ps.visitor_id`
      : sql`left join sessions s on s.session_id = ps.session_id`;
  const col = attr === 'first' ? sql`v.first_inapp` : sql`s.inapp`;
  const data = await rows<{ inapp: string | null; sessions: number }>(
    db,
    sql`with ps as (${perSession(r)})
      select ${col} as inapp, count(*)::int as sessions from ps ${join} group by 1 order by 2 desc`,
  );
  return data.map((d) => ({ inapp: d.inapp, sessions: n(d.sessions) }));
}

export async function getTopCampaigns(db: Db, r: DateRange, limit = 5): Promise<CampaignRow[]> {
  const data = await rows<Record<string, unknown>>(
    db,
    sql`with ps as (${perSession(r)})
      select s.campaign as name, count(*)::int as sessions,
        coalesce(sum(ps.orders), 0)::int as orders, coalesce(sum(ps.revenue), 0)::float8 as revenue
      from ps join sessions s on s.session_id = ps.session_id
      where s.campaign is not null and s.campaign <> ''
      group by 1 order by sessions desc, revenue desc limit ${limit}`,
  );
  return data.map((d) => ({ name: String(d.name), sessions: n(d.sessions), orders: n(d.orders), revenue: n(d.revenue) }));
}

export async function getTopLinks(db: Db, r: DateRange, limit = 5): Promise<CampaignRow[]> {
  const data = await rows<Record<string, unknown>>(
    db,
    sql`with ps as (${perSession(r)})
      select l.name as name, count(*)::int as sessions,
        coalesce(sum(ps.orders), 0)::int as orders, coalesce(sum(ps.revenue), 0)::float8 as revenue
      from ps
        join sessions s on s.session_id = ps.session_id
        join link_clicks lc on lc.id = s.link_click_id
        join links l on l.id = lc.link_id
      group by l.id, l.name order by sessions desc, revenue desc limit ${limit}`,
  );
  return data.map((d) => ({ name: String(d.name), sessions: n(d.sessions), orders: n(d.orders), revenue: n(d.revenue) }));
}

export async function getDevices(db: Db, r: DateRange): Promise<DeviceRow[]> {
  const data = await rows<{ device: string; sessions: number }>(
    db,
    sql`select coalesce(device_type, 'unknown') as device, count(distinct session_id)::int as sessions
      from events where ${inRange('received_at', r)} group by 1 order by 2 desc`,
  );
  return data.map((d) => ({ device: d.device, sessions: n(d.sessions) }));
}

export async function getRegions(db: Db, r: DateRange, limit = 8): Promise<RegionRow[]> {
  const data = await rows<{ region: string; sessions: number }>(
    db,
    sql`select coalesce(nullif(region, ''), nullif(country, ''), '알 수 없음') as region, count(distinct session_id)::int as sessions
      from events where ${inRange('received_at', r)} group by 1 order by 2 desc limit ${limit}`,
  );
  return data.map((d) => ({ region: d.region, sessions: n(d.sessions) }));
}

export async function getDashboard(
  db: Db,
  r: DateRange,
  prev: DateRange,
  attr: Attribution,
  store: Store = 'cafe24',
  vendor: VendorMode = 'include',
): Promise<Dashboard> {
  const [kpis, prevKpis, ss, prevSs, ssX, prevSsX, cp, prevCp, ep, prevEp, daily, funnel, channels, inapp, products, campaigns, links, devices, regions] =
    await Promise.all([
      getKpis(db, r),
      getKpis(db, prev),
      getSmartstoreDaily(db, r).then(sumSales),
      getSmartstoreDaily(db, prev).then(sumSales),
      getSmartstoreDaily(db, r, 'exclude').then(sumSales),
      getSmartstoreDaily(db, prev, 'exclude').then(sumSales),
      getCoupangDaily(db, r).then(sumSales),
      getCoupangDaily(db, prev).then(sumSales),
      getSupplementDaily(db, r).then(sumSupplement),
      getSupplementDaily(db, prev).then(sumSupplement),
      getDailySeries(db, r, store, vendor),
      getFunnel(db, r),
      getChannels(db, r, attr),
      getInappShare(db, r, attr),
      getTopProducts(db, r, 10, store, vendor),
      getTopCampaigns(db, r),
      getTopLinks(db, r),
      getDevices(db, r),
      getRegions(db, r),
    ]);
  const split = (t: Sales, x: Sales): SmartstoreSplit => ({ total: t, excl: x, vendor: { orders: t.orders - x.orders, revenue: t.revenue - x.revenue } });
  const ssSplit = split(ss, ssX);
  const prevSsSplit = split(prevSs, prevSsX);
  const add = supplementSales(ep);
  const prevAdd = supplementSales(prevEp);
  const sales: StoreSales = { cafe24: { orders: kpis.orders + add.orders, revenue: kpis.revenue + add.revenue }, smartstore: vendor === 'exclude' ? ssX : ss, coupang: cp };
  const prevSales: StoreSales = {
    cafe24: { orders: prevKpis.orders + prevAdd.orders, revenue: prevKpis.revenue + prevAdd.revenue },
    smartstore: vendor === 'exclude' ? prevSsX : prevSs,
    coupang: prevCp,
  };
  return {
    store,
    vendorMode: vendor,
    ssSplit,
    prevSsSplit,
    kpis: { ...kpis, ...pickSales(store, sales) },
    prevKpis: { ...prevKpis, ...pickSales(store, prevSales) },
    sales,
    supplement: ep,
    daily,
    funnel,
    channels,
    inapp,
    products,
    campaigns,
    links,
    devices,
    regions,
  };
}

/** Relative change vs previous period; null when the previous value is 0. */
export function pctChange(cur: number, prev: number): number | null {
  if (prev === 0) return cur === 0 ? 0 : null;
  return (cur - prev) / prev;
}
