/**
 * 맞춤 그래프 지표 레지스트리 — 지표의 id/그룹/단위/정의를 한 곳에서만 정의한다.
 * 순수 모듈(서버 전용 import 없음): 클라이언트 트리에서도 그대로 import 한다.
 * 실제 DB 조회는 ./data.ts 가 `source` 단위로 한 번씩 수행하고, 각 지표는 그 일별 원시합(Raw)에서 `value()`로 값을 만든다.
 *
 * 공통 규칙
 *  - 일(day) = KST 달력일. 데이터가 없는 날은 개수·금액 0, 비율은 null(분모 0)로 채운다.
 *  - 비율 지표(전환율·클릭률·CPC·CPM·ROAS)는 하루치 분자/분모를 먼저 합산한 뒤 나눈다(평균의 평균 금지). 분모 0 이면 null.
 *  - 숫자는 기존 화면과 같은 헬퍼를 재사용한다: 홈 대시보드(getSmartstoreDaily·getSupplementDaily·getRegions·getDevices·getChannels),
 *    /ads(naver_ad_daily 합계), 디스플레이(naver_display_ad_daily 합계).
 *
 * 단위: krw=원, count=개수, pct=비율(0..1, 화면에서 ×100 %). ROAS 도 pct(3.2 → 320%). rank=평균노출순위(순위 숫자, 낮을수록 상단 — 누적 안 함).
 */

export type MetricUnit = 'krw' | 'count' | 'pct' | 'rank';
export type MetricKind = 'series' | 'distribution';
export type SourceKey = 'cafe24' | 'smartstore' | 'coupang' | 'search_ads' | 'display_ads';
export type DistKey = 'cafe24_channel' | 'cafe24_region' | 'cafe24_device' | 'smartstore_inflow';
export type Raw = Record<string, number>;

export type MediumKey = 'cafe24' | 'smartstore' | 'coupang' | 'ads_search' | 'ads_display';
export const MEDIUMS: Array<{ key: MediumKey; label: string; group: 'sales' | 'ads' }> = [
  { key: 'cafe24', label: '카페24', group: 'sales' },
  { key: 'smartstore', label: '스마트스토어', group: 'sales' },
  { key: 'coupang', label: '쿠팡', group: 'sales' },
  { key: 'ads_search', label: '네이버광고_검색광고', group: 'ads' },
  { key: 'ads_display', label: '네이버광고_성과형광고', group: 'ads' },
];
export const GROUPS = [
  { key: 'sales', label: '판매채널' },
  { key: 'ads', label: '광고채널' },
] as const;

export const NO_API = 'API 미제공';
export const NOT_READY = '연동 준비 중';
export const NO_DATA = '데이터 없음';

export type Metric = {
  id: string;
  group: 'sales' | 'ads';
  medium: MediumKey;
  label: string;
  unit: MetricUnit;
  kind: MetricKind;
  enabled: boolean;
  disabledReason?: string;
  /** 정확한 산식(화면 툴팁/문서용). */
  definition: string;
  /** series: 일별 원시합을 읽어올 소스. */
  source?: SourceKey;
  /** series: 하루치 원시합 → 값. null = 정의되지 않음(분모 0). */
  value?: (raw: Raw) => number | null;
  /** distribution: 분포 조회 종류. */
  dist?: DistKey;
  /** distribution: 값의 단위 설명(세션/주문). */
  distNoun?: string;
  /** 같은 그룹의 지표끼리는 서로의 부분집합이라 누적(합산)하면 이중 계산된다. */
  overlapGroup?: string;
  /** false 면 단가·비율처럼 더할 수 없는 지표(누적 영역에서 쌓지 않음). 미지정 = unit 이 pct 가 아니면 더할 수 있음. */
  additive?: boolean;
};

/** a ÷ b, 분모가 0(이하)이면 null. */
export function ratio(a: number, b: number): number | null {
  return b > 0 ? a / b : null;
}

const g = (raw: Raw, k: string) => raw[k] ?? 0;
const mediumOf = (key: MediumKey) => MEDIUMS.find((m) => m.key === key)!;

function series(
  medium: MediumKey,
  idKey: string,
  label: string,
  unit: MetricUnit,
  source: SourceKey,
  definition: string,
  value: (raw: Raw) => number | null,
): Metric {
  return { id: `${medium}.${idKey}`, group: mediumOf(medium).group, medium, label, unit, kind: 'series', enabled: true, definition, source, value };
}
function dist(medium: MediumKey, idKey: string, label: string, kind: DistKey, noun: string, definition: string): Metric {
  return { id: `${medium}.${idKey}`, group: mediumOf(medium).group, medium, label: `[분포] ${label}`, unit: 'count', kind: 'distribution', enabled: true, definition, dist: kind, distNoun: noun };
}
function off(medium: MediumKey, idKey: string, label: string, unit: MetricUnit, kind: MetricKind, reason: string, definition: string): Metric {
  return { id: `${medium}.${idKey}`, group: mediumOf(medium).group, medium, label: kind === 'distribution' ? `[분포] ${label}` : label, unit, kind, enabled: false, disabledReason: reason, definition };
}

export const METRICS: Metric[] = [
  // ---- 카페24 (소스: events 트래커 + cafe24_orders 보완) -------------------------------------------------
  series('cafe24', 'productAmount', '상품구매금액', 'krw', 'cafe24',
    '트래커 purchase 이벤트 items 의 단가×수량 합(상품 금액만. 할인·배송비 반영 전). 상품 TOP 의 자사몰 금액과 같은 기준. 카페24 API 보완 주문(간편결제·정기결제)은 상품 내역이 없어 제외.',
    (r) => g(r, 'productAmount')),
  series('cafe24', 'paidTotal', '결제합계', 'krw', 'cafe24',
    '홈 대시보드 자사몰 매출과 동일: 트래커 purchase 이벤트 revenue(결제금액, 취소 미차감) + 카페24 API 보완 주문(간편결제·정기결제 중 트래커에 없는 주문) 결제금액. KST 주문(수신)일 기준.',
    (r) => g(r, 'trackerRevenue') + g(r, 'suppRevenue')),
  series('cafe24', 'netSales', '순매출', 'krw', 'cafe24',
    '결제합계 − 전액 취소(cafe24_orders.canceled=true)된 주문의 결제금액(주문일 기준으로 차감). 부분환불은 API 데이터에 없어 반영되지 않음. cafe24_orders 에 없는 주문은 차감 불가.',
    (r) => g(r, 'trackerRevenue') + g(r, 'suppRevenue') - g(r, 'canceledRevenue')),
  series('cafe24', 'quantity', '판매상품(수량)', 'count', 'cafe24',
    '트래커 purchase 이벤트 items 의 quantity 합. 보완 주문(간편결제·정기결제)은 상품 내역이 없어 제외.',
    (r) => g(r, 'quantity')),
  series('cafe24', 'buyers', '구매자수', 'count', 'cafe24',
    '해당 일에 purchase 이벤트가 있는 서로 다른 방문자(visitor_id) 수. 보완 주문은 방문자 정보가 없어 제외. 일별 값의 합은 기간 전체 고유 구매자수와 다를 수 있음.',
    (r) => g(r, 'buyers')),
  series('cafe24', 'sessions', '유입수', 'count', 'cafe24',
    '홈 대시보드 KPI "세션"과 동일: 해당 일 events 에 나타난 서로 다른 session_id 수(KST 수신일). 자정을 넘긴 세션은 양일에 각각 계산되어 일별 합이 기간 전체 값보다 클 수 있음.',
    (r) => g(r, 'sessions')),
  series('cafe24', 'cvr', '전환율', 'pct', 'cafe24',
    '구매 세션 ÷ 세션 (대시보드 전환율과 동일, 하루치 합산 후 나눗셈). 세션 0이면 null.',
    (r) => ratio(g(r, 'purchaseSessions'), g(r, 'sessions'))),
  dist('cafe24', 'dist.channel', '유입경로', 'cafe24_channel', '세션',
    '기간 내 세션 수를 유입 채널(sessions.channel, 마지막 터치)별로 집계 — 대시보드 채널별 성과(getChannels)와 동일. 상위 10 + 기타.'),
  dist('cafe24', 'dist.region', '유입지역', 'cafe24_region', '세션',
    '기간 내 세션 수를 지역(events.region → country → 알 수 없음)별로 집계 — 대시보드 기기·지역(getRegions)과 동일. 상위 10 + 기타.'),
  dist('cafe24', 'dist.device', 'PC/모바일', 'cafe24_device', '세션',
    '기간 내 세션 수를 기기(events.device_type: desktop/mobile/tablet…)별로 집계 — 대시보드 getDevices 와 동일.'),

  // ---- 스마트스토어 (소스: smartstore_product_orders) ----------------------------------------------------
  series('smartstore', 'productAmount', '상품구매금액', 'krw', 'smartstore',
    '상품주문별 결제금액(payment_amount) 합. 배송비 제외, 취소 미차감, 벤더 주문 포함. 벤더 구분 상세의 상품 매출 합과 같은 기준.',
    (r) => g(r, 'productAmount')),
  series('smartstore', 'exclVendor', '벤더제외매출', 'krw', 'smartstore',
    '대시보드 "벤더 제외" 매출(getSmartstoreDaily exclude): 벤더 주문(lib/naver/vendor 규칙)을 뺀 상품 결제금액 + 패키지별 배송비 1회.',
    (r) => g(r, 'exclRevenue')),
  series('smartstore', 'total', '총매출', 'krw', 'smartstore',
    '대시보드 스마트스토어 총매출(getSmartstoreDaily include): 모든 상품 결제금액 + 배송 패키지별 배송비 1회, 취소 미차감, KST 결제일 기준.',
    (r) => g(r, 'totalRevenue')),
  series('smartstore', 'quantity', '판매상품', 'count', 'smartstore',
    '상품주문 quantity 합(벤더 포함, 추가구성상품 포함).',
    (r) => g(r, 'quantity')),
  series('smartstore', 'buyers', '구매자수', 'count', 'smartstore',
    '구매자 식별 정보를 저장하지 않아 서로 다른 주문번호(order_id) 수로 대체(대시보드 주문수와 동일). 한 사람이 여러 주문하면 중복 계산.',
    (r) => g(r, 'orders')),
  off('smartstore', 'sessions', '유입수', 'count', 'series', NO_API, '스마트스토어 방문(유입) 통계는 커머스 API 로 제공되지 않음.'),
  off('smartstore', 'cvr', '전환율', 'pct', 'series', NO_API, '유입수를 알 수 없어 계산 불가.'),
  dist('smartstore', 'dist.inflow', '유입경로', 'smartstore_inflow', '주문',
    '기간 내 주문(고유 order_id)을 유입경로(inflow_path, 비어 있으면 "미확인")별로 집계. 벤더 포함. 상위 10 + 기타.'),
  off('smartstore', 'dist.region', '유입지역', 'count', 'distribution', NO_API, '유입 지역 통계는 API 로 제공되지 않음.'),

  // ---- 쿠팡 (소스: coupang_order_items, 로컬 npm run coupang:sync 로 동기화) -------------------------------
  series('coupang', 'sales', '매출', 'krw', 'coupang',
    '상품 매출(orderPrice − discountPrice, 취소 상품은 0) 합 + 배송비(배송박스당 1회). 동기화 때 목록에서 사라진 주문(출고 전 취소, MISSING)은 제외. KST 주문일 기준.',
    (r) => g(r, 'revenue')),
  series('coupang', 'quantity', '판매상품', 'count', 'coupang',
    '주문 상품 shippingCount(수량) 합. 취소 상품·MISSING 주문 제외.',
    (r) => g(r, 'quantity')),
  series('coupang', 'buyers', '구매자수', 'count', 'coupang',
    '구매자 식별 정보를 저장하지 않아 서로 다른 주문번호(orderId) 수로 대체(주문 수 기준). 한 사람이 여러 주문하면 중복 계산. MISSING 주문 제외.',
    (r) => g(r, 'orders')),
  off('coupang', 'sessions', '유입수', 'count', 'series', NO_API, '쿠팡은 유입 통계 API 를 제공하지 않음.'),
  off('coupang', 'cvr', '전환율', 'pct', 'series', NO_API, '유입수를 알 수 없어 계산 불가.'),
  off('coupang', 'dist.inflow', '유입경로', 'count', 'distribution', NO_API, '쿠팡은 유입 통계 API 를 제공하지 않음.'),
  off('coupang', 'dist.region', '유입지역', 'count', 'distribution', NO_API, '쿠팡은 유입 통계 API 를 제공하지 않음.'),

  // ---- 네이버광고_검색광고 (소스: naver_ad_daily, 카페24+스마트스토어 캠페인 전체) -----------------------------
  series('ads_search', 'cost', '총비용', 'krw', 'search_ads', '/ads 총 광고비: naver_ad_daily.cost 합(salesAmt, 모든 캠페인).', (r) => g(r, 'cost')),
  series('ads_search', 'impressions', '노출수', 'count', 'search_ads', 'naver_ad_daily.impressions 합.', (r) => g(r, 'impressions')),
  series('ads_search', 'clicks', '클릭수', 'count', 'search_ads', 'naver_ad_daily.clicks 합.', (r) => g(r, 'clicks')),
  series('ads_search', 'ctr', '클릭률', 'pct', 'search_ads', '클릭수 ÷ 노출수 (하루치 합산 후 나눗셈).', (r) => ratio(g(r, 'clicks'), g(r, 'impressions'))),
  series('ads_search', 'cpc', '평균클릭비용', 'krw', 'search_ads', '총비용 ÷ 클릭수.', (r) => ratio(g(r, 'cost'), g(r, 'clicks'))),
  series('ads_search', 'conversions', '총 전환수', 'count', 'search_ads', 'naver_ad_daily.conversions 합(API ccnt, /ads 전환수와 동일).', (r) => g(r, 'conversions')),
  series('ads_search', 'cvr', '전환율', 'pct', 'search_ads', '총 전환수 ÷ 클릭수 (하루치 합산 후 나눗셈).', (r) => ratio(g(r, 'conversions'), g(r, 'clicks'))),
  series('ads_search', 'cpa', '전환당비용', 'krw', 'search_ads', '총비용 ÷ 총 전환수.', (r) => ratio(g(r, 'cost'), g(r, 'conversions'))),
  series('ads_search', 'convRevenue', '총 전환매출', 'krw', 'search_ads', 'naver_ad_daily.conv_revenue 합(API convAmt, /ads 전환매출과 동일).', (r) => g(r, 'convRevenue')),
  series('ads_search', 'roas', '광고수익률', 'pct', 'search_ads', '총 전환매출 ÷ 총비용 (/ads ROAS 와 동일).', (r) => ratio(g(r, 'convRevenue'), g(r, 'cost'))),
  series('ads_search', 'avgRank', '평균노출순위', 'rank', 'search_ads', '노출수 가중 평균 순위(API avgRnk × 노출수 합 ÷ 노출수 합). 낮을수록 상단 노출. 누적하지 않음.', (r) => ratio(g(r, 'rankWeighted'), g(r, 'impressions'))),
  series('ads_search', 'purchases', '구매완료 수', 'count', 'search_ads', 'naver_ad_daily.purchases 합: 전환상세 보고서(AD_CONVERSION_DETAIL)의 구매완료(purchase) 전환 수, 직접+간접 합. 보고서 보관 45일 이내만 채워짐.', (r) => g(r, 'purchases')),
  series('ads_search', 'purchaseRevenue', '구매완료 전환매출', 'krw', 'search_ads', 'naver_ad_daily.purchase_revenue 합: 전환상세 보고서의 구매완료 전환매출(직접+간접).', (r) => g(r, 'purchaseRevenue')),
  series('ads_search', 'purchaseRoas', '구매완료 광고수익률', 'pct', 'search_ads', '구매완료 전환매출 ÷ 총비용.', (r) => ratio(g(r, 'purchaseRevenue'), g(r, 'cost'))),
  series('ads_search', 'cartAdds', '장바구니 담기 수', 'count', 'search_ads', 'naver_ad_daily.cart_adds 합: 전환상세 보고서의 장바구니 담기(add_to_cart) 전환 수(직접+간접).', (r) => g(r, 'cartAdds')),

  // ---- 네이버광고_성과형광고 (소스: naver_display_ad_daily) ----------------------------------------------
  series('ads_display', 'cost', '총비용', 'krw', 'display_ads', 'naver_display_ad_daily.cost 합.', (r) => g(r, 'cost')),
  series('ads_display', 'impressions', '노출수', 'count', 'display_ads', 'naver_display_ad_daily.impressions 합.', (r) => g(r, 'impressions')),
  series('ads_display', 'cpm', '평균CPM', 'krw', 'display_ads', '총비용 ÷ 노출수 × 1000 (1,000회 노출당 비용).', (r) => {
    const v = ratio(g(r, 'cost'), g(r, 'impressions'));
    return v === null ? null : v * 1000;
  }),
  series('ads_display', 'clicks', '클릭수', 'count', 'display_ads', 'naver_display_ad_daily.clicks 합.', (r) => g(r, 'clicks')),
  series('ads_display', 'cpc', '평균CPC', 'krw', 'display_ads', '총비용 ÷ 클릭수.', (r) => ratio(g(r, 'cost'), g(r, 'clicks'))),
  series('ads_display', 'ctr', '클릭률', 'pct', 'display_ads', '클릭수 ÷ 노출수 (하루치 합산 후 나눗셈).', (r) => ratio(g(r, 'clicks'), g(r, 'impressions'))),
  series('ads_display', 'conversions', '총 전환수', 'count', 'display_ads', 'naver_display_ad_daily.conversions 합(보고서 "총 전환수").', (r) => g(r, 'conversions')),
  series('ads_display', 'cvr', '전환율', 'pct', 'display_ads', '총 전환수 ÷ 클릭수.', (r) => ratio(g(r, 'conversions'), g(r, 'clicks'))),
  series('ads_display', 'cpa', '전환당비용', 'krw', 'display_ads', '총비용 ÷ 총 전환수.', (r) => ratio(g(r, 'cost'), g(r, 'conversions'))),
  series('ads_display', 'cartAdds', '장바구니 담기 수', 'count', 'display_ads', 'naver_display_ad_daily.cart_adds 합(보고서 "장바구니 담기 수").', (r) => g(r, 'cartAdds')),
  series('ads_display', 'purchases', '구매완료 수', 'count', 'display_ads', 'naver_display_ad_daily.purchases 합(보고서 "구매완료수").', (r) => g(r, 'purchases')),
  series('ads_display', 'convRevenue', '총전환매출', 'krw', 'display_ads', 'naver_display_ad_daily.conv_revenue 합(보고서 "총전환매출액", /ads 디스플레이 전환매출과 동일).', (r) => g(r, 'convRevenue')),
  series('ads_display', 'purchaseRevenue', '구매완료 전환매출', 'krw', 'display_ads', 'naver_display_ad_daily.purchase_revenue 합(보고서 "구매완료전환매출액").', (r) => g(r, 'purchaseRevenue')),
  series('ads_display', 'roas', '총 광고수익률', 'pct', 'display_ads', '총전환매출 ÷ 총비용 (/ads 디스플레이 ROAS 와 동일).', (r) => ratio(g(r, 'convRevenue'), g(r, 'cost'))),
  series('ads_display', 'purchaseRoas', '구매완료 광고수익률', 'pct', 'display_ads', '구매완료 전환매출 ÷ 총비용. (/ads 의 ROAS 는 총전환매출 기준이라 값이 다를 수 있음.)', (r) => ratio(g(r, 'purchaseRevenue'), g(r, 'cost'))),
];

// 겹치는(이중 계산되는) 지표 그룹 — 누적 영역에서 함께 쌓으면 합계가 실제보다 커진다.
const OVERLAP_GROUPS: Record<string, string[]> = {
  'cafe24.sales': ['cafe24.productAmount', 'cafe24.paidTotal', 'cafe24.netSales'],
  'smartstore.sales': ['smartstore.productAmount', 'smartstore.exclVendor', 'smartstore.total'],
  'ads_display.conv': ['ads_display.convRevenue', 'ads_display.purchaseRevenue'],
  'ads_display.convCount': ['ads_display.conversions', 'ads_display.purchases'],
  'ads_search.conv': ['ads_search.convRevenue', 'ads_search.purchaseRevenue'],
  'ads_search.convCount': ['ads_search.conversions', 'ads_search.purchases'],
};
// 금액 단위지만 단가(나눗셈 결과)라 더할 수 없는 지표
const NON_ADDITIVE = ['ads_search.cpc', 'ads_search.cpa', 'ads_search.avgRank', 'ads_display.cpc', 'ads_display.cpm', 'ads_display.cpa'];
for (const [grp, ids] of Object.entries(OVERLAP_GROUPS)) for (const id of ids) METRICS.find((m) => m.id === id)!.overlapGroup = grp;
for (const id of NON_ADDITIVE) METRICS.find((m) => m.id === id)!.additive = false;

const BY_ID = new Map(METRICS.map((m) => [m.id, m]));
export const getMetric = (id: string): Metric | undefined => BY_ID.get(id);
export const mediumLabel = (m: MediumKey) => mediumOf(m).label;
/** 범례/표 머리글: "매체 · 지표". */
export const metricFullLabel = (m: Metric) => `${mediumLabel(m.medium)} · ${m.label}`;

/** 선택 가능한 최대 개수(색상 팔레트 ≤ 10). */
export const MAX_SERIES = 10;
export const MAX_DISTRIBUTIONS = 4;
/** `m` 파라미터가 없을 때의 기본 선택. */
export const DEFAULT_METRIC_IDS = ['cafe24.netSales', 'smartstore.total', 'ads_search.cost'];

/**
 * `?m=a,b,c` 파싱: 레지스트리에 없는 id·비활성 id·중복은 버리고, 개수 한도(시리즈 10, 분포 4)를 넘는 것은 뒤에서 자른다.
 * 파라미터가 아예 없으면(undefined) 기본값, 있으나 전부 무효/빈 값이면 빈 선택.
 */
export function parseMetricIds(raw: string | string[] | undefined | null): string[] {
  if (raw === undefined || raw === null) return [...DEFAULT_METRIC_IDS];
  const text = Array.isArray(raw) ? raw[0] ?? '' : raw;
  return sanitizeMetricIds(text.split(','));
}

export function sanitizeMetricIds(ids: string[]): string[] {
  const out: string[] = [];
  let nSeries = 0;
  let nDist = 0;
  for (const idRaw of ids) {
    const id = idRaw.trim();
    const m = BY_ID.get(id);
    if (!m || !m.enabled || out.includes(id)) continue;
    if (m.kind === 'series') {
      if (nSeries >= MAX_SERIES) continue;
      nSeries++;
    } else {
      if (nDist >= MAX_DISTRIBUTIONS) continue;
      nDist++;
    }
    out.push(id);
  }
  return out;
}

/** 일별 값 배열: 소스 원시합(날짜→Raw)을 days 순서로 펼친다. 없는 날은 빈 Raw(개수·금액 0, 비율 null). */
export function computeSeries(metric: Metric, rawByDay: Map<string, Raw>, days: string[]): Array<number | null> {
  const fn = metric.value;
  if (!fn) return days.map(() => null);
  return days.map((d) => fn(rawByDay.get(d) ?? {}));
}

export type DistRow = { label: string; value: number; share: number };
/** 상위 N + 기타. share = value ÷ 전체 합 (전체 0 이면 0). 입력은 값 내림차순이 아니어도 된다. */
export function topWithOther(rows: Array<{ label: string; value: number }>, top = 10): DistRow[] {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'ko'));
  const total = sorted.reduce((a, r) => a + r.value, 0);
  const head = sorted.slice(0, top);
  const restSum = sorted.slice(top).reduce((a, r) => a + r.value, 0);
  const out = head.map((r) => ({ ...r, share: total ? r.value / total : 0 }));
  if (restSum > 0) out.push({ label: '기타', value: restSum, share: total ? restSum / total : 0 });
  return out;
}

/** 누적(합산)이 의미 있는 시리즈 지표인가: 비율(pct)·단가(CPC/CPM)는 제외. */
export const isAdditive = (m: Metric): boolean => m.kind === 'series' && m.unit !== 'pct' && m.unit !== 'rank' && m.additive !== false;

/** 선택된 지표 중 서로 겹치는(이중 계산) 묶음. 같은 overlapGroup 에 2개 이상 선택된 경우만. */
export function findOverlaps(metrics: Metric[]): Metric[][] {
  const byGroup = new Map<string, Metric[]>();
  for (const m of metrics) if (m.overlapGroup) byGroup.set(m.overlapGroup, [...(byGroup.get(m.overlapGroup) ?? []), m]);
  return [...byGroup.values()].filter((list) => list.length >= 2);
}
