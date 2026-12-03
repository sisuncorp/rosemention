import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { TIMEZONE } from '@/lib/config';
import { getChannels, getCoupangDaily, getDevices, getRegions, getSmartstoreDaily, getSupplementDaily } from '@/lib/queries/dashboard';
import { eachDay, inRange, type DateRange } from '@/lib/queries/range';
import { rows } from '@/lib/queries/util';
import {
  computeSeries,
  getMetric,
  sanitizeMetricIds,
  topWithOther,
  type DistKey,
  type DistRow,
  type Raw,
  type SourceKey,
} from './metrics';
import { WEEKLY_THRESHOLD_DAYS, computeWeeklySeries, weekBuckets } from './weekly';

const n = (v: unknown) => Number(v ?? 0);
const dayOf = (col: string) => sql.raw(`to_char((${col} at time zone '${TIMEZONE}')::date, 'YYYY-MM-DD')`);

type RawByDay = Map<string, Raw>;
const rawAt = (m: RawByDay, day: string): Raw => {
  let r = m.get(day);
  if (!r) m.set(day, (r = {}));
  return r;
};

/** 카페24: 이벤트(세션·구매·상품) + 보완 주문 + 취소 주문. 기존 대시보드 헬퍼를 재사용. */
async function fetchCafe24(db: Db, r: DateRange): Promise<RawByDay> {
  const [ev, items, supp, canceledTracker, canceledSupp] = await Promise.all([
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('received_at')} as day,
          count(distinct session_id)::int as sessions,
          (count(distinct session_id) filter (where event_type = 'purchase'))::int as purchase_sessions,
          coalesce(sum((props->>'revenue')::numeric) filter (where event_type = 'purchase'), 0)::float8 as revenue,
          (count(distinct visitor_id) filter (where event_type = 'purchase'))::int as buyers
        from events where ${inRange('received_at', r)} group by 1`,
    ),
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('e.received_at')} as day,
          coalesce(sum(coalesce((i->>'price')::numeric, 0) * coalesce((i->>'quantity')::numeric, 1)), 0)::float8 as amount,
          coalesce(sum(coalesce((i->>'quantity')::numeric, 1)), 0)::float8 as quantity
        from events e,
          jsonb_array_elements(case when jsonb_typeof(e.props->'items') = 'array' then e.props->'items' else '[]'::jsonb end) i
        where e.event_type = 'purchase' and ${inRange('e.received_at', r)} group by 1`,
    ),
    getSupplementDaily(db, r),
    // 트래커가 본 주문 중 카페24 API 에서 전액 취소된 주문의 결제금액(구매 이벤트 수신일 기준)
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('e.received_at')} as day, coalesce(sum(c.payment_amount), 0)::float8 as amount
        from events e join cafe24_orders c on c.order_id = e.props->>'order_id'
        where e.event_type = 'purchase' and c.canceled and ${inRange('e.received_at', r)} group by 1`,
    ),
    // 보완 주문(간편결제·정기결제) 중 취소된 주문 — getSupplementDaily 와 같은 조건 + canceled
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('c.order_date')} as day, coalesce(sum(c.payment_amount), 0)::float8 as amount
        from cafe24_orders c
        where (c.subscription or c.easypay is not null) and c.canceled and ${inRange('c.order_date', r)}
          and not exists (select 1 from events e where e.event_type = 'purchase' and e.props->>'order_id' = c.order_id)
        group by 1`,
    ),
  ]);
  const out: RawByDay = new Map();
  for (const d of ev) {
    Object.assign(rawAt(out, String(d.day)), {
      sessions: n(d.sessions),
      purchaseSessions: n(d.purchase_sessions),
      trackerRevenue: n(d.revenue),
      buyers: n(d.buyers),
    });
  }
  for (const d of items) Object.assign(rawAt(out, String(d.day)), { productAmount: n(d.amount), quantity: n(d.quantity) });
  for (const [day, s] of supp) rawAt(out, day).suppRevenue = s.easypay.revenue + s.subscription.revenue;
  for (const d of canceledTracker) rawAt(out, String(d.day)).canceledRevenue = n(d.amount);
  for (const d of canceledSupp) {
    const raw = rawAt(out, String(d.day));
    raw.canceledRevenue = (raw.canceledRevenue ?? 0) + n(d.amount);
  }
  return out;
}

/** 스마트스토어: 총매출·벤더제외·주문수는 대시보드 헬퍼, 상품금액·수량만 추가 조회. */
async function fetchSmartstore(db: Db, r: DateRange): Promise<RawByDay> {
  const [total, excl, lines] = await Promise.all([
    getSmartstoreDaily(db, r, 'include'),
    getSmartstoreDaily(db, r, 'exclude'),
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('payment_date')} as day,
          coalesce(sum(payment_amount), 0)::float8 as amount, coalesce(sum(quantity), 0)::float8 as quantity
        from smartstore_product_orders where ${inRange('payment_date', r)} group by 1`,
    ),
  ]);
  const out: RawByDay = new Map();
  for (const [day, s] of total) Object.assign(rawAt(out, day), { totalRevenue: s.revenue, orders: s.orders });
  for (const [day, s] of excl) rawAt(out, day).exclRevenue = s.revenue;
  for (const d of lines) Object.assign(rawAt(out, String(d.day)), { productAmount: n(d.amount), quantity: n(d.quantity) });
  return out;
}

/** 쿠팡: 매출·주문수는 대시보드 헬퍼(getCoupangDaily), 수량만 추가 조회. */
async function fetchCoupang(db: Db, r: DateRange): Promise<RawByDay> {
  const [daily, lines] = await Promise.all([
    getCoupangDaily(db, r),
    rows<Record<string, unknown>>(
      db,
      sql`select ${dayOf('ordered_at')} as day, coalesce(sum(quantity), 0)::float8 as quantity
        from coupang_order_items
        where status is distinct from 'MISSING' and not canceled and ${inRange('ordered_at', r)} group by 1`,
    ),
  ]);
  const out: RawByDay = new Map();
  for (const [day, s] of daily) Object.assign(rawAt(out, day), { revenue: s.revenue, orders: s.orders });
  for (const d of lines) rawAt(out, String(d.day)).quantity = n(d.quantity);
  return out;
}

async function fetchAds(db: Db, r: DateRange, table: 'naver_ad_daily' | 'naver_display_ad_daily'): Promise<RawByDay> {
  const display = table === 'naver_display_ad_daily';
  const t = sql.raw(table);
  const data = await rows<Record<string, unknown>>(
    db,
    sql`select to_char(date, 'YYYY-MM-DD') as day,
        coalesce(sum(impressions), 0)::float8 as impressions,
        coalesce(sum(clicks), 0)::float8 as clicks,
        coalesce(sum(cost), 0)::float8 as cost,
        coalesce(sum(conv_revenue), 0)::float8 as conv_revenue,
        coalesce(sum(conversions), 0)::float8 as conversions,
        coalesce(sum(purchases), 0)::float8 as purchases,
        coalesce(sum(purchase_revenue), 0)::float8 as purchase_revenue,
        coalesce(sum(cart_adds), 0)::float8 as cart_adds
        ${display ? sql`` : sql`, coalesce(sum(rank_weighted), 0)::float8 as rank_weighted`}
      from ${t} where date >= ${r.from}::date and date <= ${r.to}::date group by date`,
  );
  const out: RawByDay = new Map();
  for (const d of data) {
    Object.assign(rawAt(out, String(d.day)), {
      impressions: n(d.impressions),
      clicks: n(d.clicks),
      cost: n(d.cost),
      convRevenue: n(d.conv_revenue),
      conversions: n(d.conversions),
      purchases: n(d.purchases),
      purchaseRevenue: n(d.purchase_revenue),
      cartAdds: n(d.cart_adds),
      ...(display ? {} : { rankWeighted: n(d.rank_weighted) }),
    });
  }
  return out;
}

const SOURCES: Record<SourceKey, (db: Db, r: DateRange) => Promise<RawByDay>> = {
  cafe24: fetchCafe24,
  smartstore: fetchSmartstore,
  coupang: fetchCoupang,
  search_ads: (db, r) => fetchAds(db, r, 'naver_ad_daily'),
  display_ads: (db, r) => fetchAds(db, r, 'naver_display_ad_daily'),
};

async function fetchDistribution(db: Db, r: DateRange, kind: DistKey): Promise<DistRow[]> {
  switch (kind) {
    case 'cafe24_channel':
      return topWithOther((await getChannels(db, r, 'last')).map((c) => ({ label: c.channel, value: c.sessions })));
    case 'cafe24_region':
      return topWithOther((await getRegions(db, r, 1000)).map((c) => ({ label: c.region, value: c.sessions })));
    case 'cafe24_device':
      return topWithOther((await getDevices(db, r)).map((c) => ({ label: c.device, value: c.sessions })));
    case 'smartstore_inflow': {
      const data = await rows<{ path: string; orders: number }>(
        db,
        sql`select coalesce(nullif(btrim(inflow_path), ''), '미확인') as path, count(distinct order_id)::int as orders
          from smartstore_product_orders where ${inRange('payment_date', r)} group by 1`,
      );
      return topWithOther(data.map((d) => ({ label: d.path, value: n(d.orders) })));
    }
  }
}

export type ChartData = {
  days: string[];
  /** 선택된 시리즈 지표 id → 일별 값(days 와 같은 순서). null = 정의되지 않음(분모 0). */
  series: Record<string, Array<number | null>>;
  /** 선택된 분포 지표 id → 상위 10 + 기타. */
  distributions: Record<string, DistRow[]>;
  /** 31일 초과 기간에서만: 주별(월요일 시작) 합계. weeks = 각 주의 월요일. */
  weekly?: { weeks: string[]; series: Record<string, Array<number | null>> };
};

/**
 * 선택한 지표의 일별 값과 분포를 조회한다. 알 수 없거나 비활성인 id 는 무시.
 * 소스(테이블)당 한 번씩만 조회하고(지표당 X), 날짜는 KST 로 0 채움한다.
 */
export async function getChartData(db: Db, range: DateRange, metricIds: string[]): Promise<ChartData> {
  const ids = sanitizeMetricIds(metricIds);
  const days = eachDay(range.from, range.to);
  const metrics = ids.map((id) => getMetric(id)!);
  const sources = [...new Set(metrics.flatMap((m) => (m.kind === 'series' && m.source ? [m.source] : [])))];
  const dists = metrics.filter((m) => m.kind === 'distribution' && m.dist);

  const [rawList, distList] = await Promise.all([
    Promise.all(sources.map((s) => SOURCES[s](db, range))),
    Promise.all(dists.map((m) => fetchDistribution(db, range, m.dist!))),
  ]);
  const raw = new Map(sources.map((s, i) => [s, rawList[i]]));
  const series: ChartData['series'] = {};
  for (const m of metrics) if (m.kind === 'series' && m.source) series[m.id] = computeSeries(m, raw.get(m.source)!, days);
  const distributions: ChartData['distributions'] = {};
  dists.forEach((m, i) => (distributions[m.id] = distList[i]));
  let weekly: ChartData['weekly'];
  if (days.length > WEEKLY_THRESHOLD_DAYS) {
    const buckets = weekBuckets(days);
    weekly = { weeks: buckets.map((b) => b.start), series: {} };
    for (const m of metrics) if (m.kind === 'series' && m.source) weekly.series[m.id] = computeWeeklySeries(m, raw.get(m.source)!, buckets);
  }
  return { days, series, distributions, weekly };
}
