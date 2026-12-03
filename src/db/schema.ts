import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const events = pgTable(
  'events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    receivedAt: tstz('received_at').notNull().defaultNow(),
    occurredAt: tstz('occurred_at'),
    eventType: text('event_type').notNull(),
    visitorId: text('visitor_id').notNull(),
    sessionId: text('session_id').notNull(),
    isNewVisitor: boolean('is_new_visitor').notNull().default(false),
    visitCount: integer('visit_count').notNull().default(1),
    url: text('url'),
    path: text('path'),
    title: text('title'),
    pageType: text('page_type'),
    prevPath: text('prev_path'),
    engagedMs: integer('engaged_ms'),
    referrer: text('referrer'),
    referrerHost: text('referrer_host'),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    utmTerm: text('utm_term'),
    utmContent: text('utm_content'),
    clickIds: jsonb('click_ids').$type<Record<string, string>>(),
    inapp: text('inapp'),
    linkClickId: uuid('link_click_id'),
    channel: text('channel'),
    deviceType: text('device_type'),
    os: text('os'),
    osVersion: text('os_version'),
    browser: text('browser'),
    browserVersion: text('browser_version'),
    userAgent: text('user_agent'),
    country: text('country'),
    region: text('region'),
    ipHash: text('ip_hash'),
    props: jsonb('props').$type<Record<string, unknown>>(),
  },
  (t) => [
    index('events_received_at_idx').on(t.receivedAt.desc()),
    index('events_type_received_idx').on(t.eventType, t.receivedAt),
    index('events_session_idx').on(t.sessionId),
    index('events_visitor_idx').on(t.visitorId),
    index('events_channel_received_idx').on(t.channel, t.receivedAt),
    uniqueIndex('events_purchase_order_uniq')
      .on(sql`(props->>'order_id')`)
      .where(sql`event_type = 'purchase'`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    sessionId: text('session_id').primaryKey(),
    visitorId: text('visitor_id').notNull(),
    startedAt: tstz('started_at').notNull().defaultNow(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    landingPath: text('landing_path'),
    channel: text('channel'),
    source: text('source'),
    medium: text('medium'),
    campaign: text('campaign'),
    inapp: text('inapp'),
    clickIds: jsonb('click_ids').$type<Record<string, string>>(),
    linkClickId: uuid('link_click_id'),
    referrerHost: text('referrer_host'),
    pageviews: integer('pageviews').notNull().default(0),
    isNewVisitor: boolean('is_new_visitor').notNull().default(false),
    hasPurchase: boolean('has_purchase').notNull().default(false),
    revenue: numeric('revenue', { precision: 14, scale: 2 }).notNull().default('0'),
  },
  (t) => [
    index('sessions_started_idx').on(t.startedAt),
    index('sessions_visitor_idx').on(t.visitorId),
    index('sessions_channel_started_idx').on(t.channel, t.startedAt),
  ],
);

export const visitors = pgTable('visitors', {
  visitorId: text('visitor_id').primaryKey(),
  firstSeenAt: tstz('first_seen_at').notNull().defaultNow(),
  lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
  visitCount: integer('visit_count').notNull().default(1),
  firstChannel: text('first_channel'),
  firstSource: text('first_source'),
  firstMedium: text('first_medium'),
  firstCampaign: text('first_campaign'),
  firstInapp: text('first_inapp'),
  firstLinkClickId: uuid('first_link_click_id'),
});

export const admins = pgTable('admins', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: tstz('locked_until'),
  lastLoginAt: tstz('last_login_at'),
  createdAt: tstz('created_at').notNull().defaultNow(),
});

/** Failed logins per (username, client IP hash). Locks are scoped to the pair so one attacker cannot lock out the real admin. */
export const loginFailures = pgTable(
  'login_failures',
  {
    username: text('username').notNull(),
    ipHash: text('ip_hash').notNull(),
    failedCount: integer('failed_count').notNull().default(0),
    lockedUntil: tstz('locked_until'),
    updatedAt: tstz('updated_at'),
  },
  (t) => [primaryKey({ columns: [t.username, t.ipHash] })],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    adminId: integer('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    expiresAt: tstz('expires_at').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
  },
  (t) => [index('admin_sessions_admin_idx').on(t.adminId)],
);

export const links = pgTable(
  'links',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    destinationUrl: text('destination_url').notNull(),
    channel: text('channel').notNull(),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    utmContent: text('utm_content'),
    createdBy: integer('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: tstz('created_at').notNull().defaultNow(),
    archivedAt: tstz('archived_at'),
  },
  (t) => [index('links_created_idx').on(t.createdAt)],
);

export const linkClicks = pgTable(
  'link_clicks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkId: integer('link_id')
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    clickedAt: tstz('clicked_at').notNull().defaultNow(),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    deviceType: text('device_type'),
    inapp: text('inapp'),
    referrer: text('referrer'),
    isBot: boolean('is_bot').notNull().default(false),
  },
  (t) => [
    index('link_clicks_link_clicked_idx').on(t.linkId, t.clickedAt),
    index('link_clicks_clicked_idx').on(t.clickedAt),
  ],
);

export const dailyStats = pgTable(
  'daily_stats',
  {
    date: date('date', { mode: 'string' }).notNull(),
    dimension: text('dimension').notNull(),
    key: text('key').notNull(),
    visitors: integer('visitors').notNull().default(0),
    sessions: integer('sessions').notNull().default(0),
    pageviews: integer('pageviews').notNull().default(0),
    productViews: integer('product_views').notNull().default(0),
    addToCarts: integer('add_to_carts').notNull().default(0),
    checkouts: integer('checkouts').notNull().default(0),
    orders: integer('orders').notNull().default(0),
    revenue: numeric('revenue', { precision: 14, scale: 2 }).notNull().default('0'),
  },
  (t) => [primaryKey({ columns: [t.date, t.dimension, t.key] })],
);

/** Smartstore (Naver Commerce API) product orders. No orderer/receiver personal data is stored. */
export const smartstoreProductOrders = pgTable(
  'smartstore_product_orders',
  {
    productOrderId: text('product_order_id').primaryKey(),
    orderId: text('order_id').notNull(),
    paymentDate: tstz('payment_date'),
    orderDate: tstz('order_date'),
    status: text('status'),
    claimType: text('claim_type'),
    claimStatus: text('claim_status'),
    productId: text('product_id'),
    productName: text('product_name'),
    /** 단일상품 | 조합형옵션상품 | 추가구성상품 (add-ons share the main product's id) */
    productClass: text('product_class'),
    quantity: integer('quantity').notNull().default(0),
    /** initialPaymentAmount: product amount paid at checkout (cancellations not deducted). */
    paymentAmount: numeric('payment_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    /** deliveryFeeAmount - deliveryDiscountAmount; repeated on every line of a bundle (count once per package). */
    deliveryFee: numeric('delivery_fee', { precision: 14, scale: 2 }).notNull().default('0'),
    packageNumber: text('package_number'),
    remainPaymentAmount: numeric('remain_payment_amount', { precision: 14, scale: 2 }),
    inflowPath: text('inflow_path'),
    lastChangedAt: tstz('last_changed_at'),
    syncedAt: tstz('synced_at').notNull().defaultNow(),
  },
  (t) => [
    index('smartstore_po_payment_idx').on(t.paymentDate),
    index('smartstore_po_order_idx').on(t.orderId),
  ],
);

export const syncState = pgTable('sync_state', {
  key: text('key').primaryKey(),
  cursor: tstz('cursor'),
  lastRunAt: tstz('last_run_at'),
  lastSuccessAt: tstz('last_success_at'),
  lastError: text('last_error'),
  lockedUntil: tstz('locked_until'),
});

/** Cafe24 Admin API orders (used to backfill easy-pay orders the tracker misses). No buyer personal data. */
export const cafe24Orders = pgTable(
  'cafe24_orders',
  {
    orderId: text('order_id').primaryKey(),
    orderDate: tstz('order_date'),
    paymentDate: tstz('payment_date'),
    paymentAmount: numeric('payment_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    paid: boolean('paid').notNull().default(false),
    canceled: boolean('canceled').notNull().default(false),
    /** Raw payment descriptors kept so the easy-pay rule can be re-applied. */
    paymentMethods: text('payment_methods'),
    paymentMethodNames: text('payment_method_names'),
    easypayName: text('easypay_name'),
    marketId: text('market_id'),
    /** 'kakaopay' | 'naverpay' | null */
    easypay: text('easypay'),
    /** Auto-payment (정기결제) order: created without the buyer visiting the shop. */
    subscription: boolean('subscription').notNull().default(false),
    syncedAt: tstz('synced_at').notNull().defaultNow(),
  },
  (t) => [index('cafe24_orders_order_date_idx').on(t.orderDate)],
);

/**
 * Coupang (Wing OPEN API) order items, one row per shipment box x vendor item. No orderer/receiver data is stored.
 * `shipping_price` is stored on the FIRST item of each shipment box only (0 on the others), so plain sums count it once.
 * `status` is the order-sheet status, or 'MISSING' for rows that vanished from a re-pulled day (pre-shipment cancel);
 * MISSING rows are excluded from revenue.
 */
export const coupangOrderItems = pgTable(
  'coupang_order_items',
  {
    /** `${shipmentBoxId}:${vendorItemId}` */
    id: text('id').primaryKey(),
    orderId: text('order_id').notNull(),
    shipmentBoxId: text('shipment_box_id').notNull(),
    vendorItemId: text('vendor_item_id').notNull(),
    orderedAt: tstz('ordered_at'),
    paidAt: tstz('paid_at'),
    status: text('status'),
    sellerProductId: text('seller_product_id'),
    productName: text('product_name'),
    quantity: integer('quantity').notNull().default(0),
    salesPrice: numeric('sales_price', { precision: 14, scale: 2 }).notNull().default('0'),
    orderPrice: numeric('order_price', { precision: 14, scale: 2 }).notNull().default('0'),
    discountPrice: numeric('discount_price', { precision: 14, scale: 2 }).notNull().default('0'),
    /** max(orderPrice - discountPrice, 0), 0 when canceled. Excludes shipping. */
    revenue: numeric('revenue', { precision: 14, scale: 2 }).notNull().default('0'),
    shippingPrice: numeric('shipping_price', { precision: 14, scale: 2 }).notNull().default('0'),
    canceled: boolean('canceled').notNull().default(false),
    syncedAt: tstz('synced_at').notNull().defaultNow(),
  },
  (t) => [index('coupang_items_ordered_idx').on(t.orderedAt), index('coupang_items_order_idx').on(t.orderId)],
);

/** OAuth tokens per Cafe24 mall. The refresh token rotates on every use, so it is saved immediately. */
export const cafe24Tokens = pgTable('cafe24_tokens', {
  mallId: text('mall_id').primaryKey(),
  accessToken: text('access_token'),
  accessExpiresAt: tstz('access_expires_at'),
  refreshToken: text('refresh_token').notNull(),
  refreshExpiresAt: tstz('refresh_expires_at'),
  scopes: text('scopes'),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

/** Naver Search Ad daily stats per campaign (from /stats). */
export const naverAdDaily = pgTable(
  'naver_ad_daily',
  {
    date: date('date', { mode: 'string' }).notNull(),
    campaignId: text('campaign_id').notNull(),
    campaignName: text('campaign_name').notNull(),
    campaignType: text('campaign_type'),
    /** 'cafe24' | 'smartstore', from the campaign name */
    store: text('store').notNull(),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    cost: numeric('cost', { precision: 14, scale: 2 }).notNull().default('0'),
    conversions: numeric('conversions', { precision: 12, scale: 2 }).notNull().default('0'),
    convRevenue: numeric('conv_revenue', { precision: 14, scale: 2 }).notNull().default('0'),
    /** 구매완료(purchase) 전환 수·매출, 장바구니 담기(add_to_cart) 수 — AD_CONVERSION_DETAIL 보고서(직접+간접) 합 */
    purchases: numeric('purchases', { precision: 12, scale: 2 }).notNull().default('0'),
    purchaseRevenue: numeric('purchase_revenue', { precision: 14, scale: 2 }).notNull().default('0'),
    cartAdds: numeric('cart_adds', { precision: 12, scale: 2 }).notNull().default('0'),
    /** avgRnk × impressions, for an impression-weighted average rank */
    rankWeighted: numeric('rank_weighted', { precision: 16, scale: 2 }).notNull().default('0'),
    syncedAt: tstz('synced_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.date, t.campaignId] })],
);

/**
 * Naver display ads (성과형 디스플레이 / GFA, ADVoost): no public API, so rows come from a report CSV upload or
 * manual entry. One row per day and campaign; re-uploading the same day overwrites. store defaults to
 * 'smartstore' (all GFA spend is counted as 스마트스토어) but stays a column so that can change.
 */
export const naverDisplayAdDaily = pgTable(
  'naver_display_ad_daily',
  {
    date: date('date', { mode: 'string' }).notNull(),
    campaignId: text('campaign_id').notNull(),
    campaignName: text('campaign_name').notNull(),
    objective: text('objective'),
    store: text('store').notNull().default('smartstore'),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    cost: numeric('cost', { precision: 14, scale: 2 }).notNull().default('0'),
    conversions: numeric('conversions', { precision: 12, scale: 2 }).notNull().default('0'),
    purchases: integer('purchases').notNull().default(0),
    cartAdds: integer('cart_adds').notNull().default(0),
    convRevenue: numeric('conv_revenue', { precision: 14, scale: 2 }).notNull().default('0'),
    purchaseRevenue: numeric('purchase_revenue', { precision: 14, scale: 2 }).notNull().default('0'),
    /** 'upload' | 'manual' */
    source: text('source').notNull().default('upload'),
    updatedBy: integer('updated_by'),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.date, t.campaignId] })],
);

/**
 * Product id → catalog product, remembered once a name matched, so a product keeps its grouping
 * after an admin renames it. store: 'cafe24' (product_no) | 'smartstore' (product id).
 */
export const productLinks = pgTable(
  'product_links',
  {
    store: text('store').notNull(),
    productId: text('product_id').notNull(),
    groupId: text('group_id').notNull(),
    matchedName: text('matched_name'),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.store, t.productId] })],
);

/** 맞춤 그래프 saved views, shared by all admins. metrics = registry ids, range = '7d' | '30d' | 'today' | 'YYYY-MM-DD~YYYY-MM-DD'. */
export const chartViews = pgTable('chart_views', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  metrics: text('metrics').array().notNull(),
  range: text('range').notNull(),
  chart: text('chart'),
  createdBy: integer('created_by').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: tstz('created_at').notNull().defaultNow(),
});

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Visitor = typeof visitors.$inferSelect;
export type NewVisitor = typeof visitors.$inferInsert;
export type Link = typeof links.$inferSelect;
export type NewLink = typeof links.$inferInsert;
export type LinkClick = typeof linkClicks.$inferSelect;
export type NewLinkClick = typeof linkClicks.$inferInsert;
export type Admin = typeof admins.$inferSelect;
export type NewAdmin = typeof admins.$inferInsert;
export type AdminSession = typeof adminSessions.$inferSelect;
export type NewAdminSession = typeof adminSessions.$inferInsert;
export type DailyStat = typeof dailyStats.$inferSelect;
export type NewDailyStat = typeof dailyStats.$inferInsert;
export type SmartstoreProductOrder = typeof smartstoreProductOrders.$inferSelect;
export type NewSmartstoreProductOrder = typeof smartstoreProductOrders.$inferInsert;
export type CoupangOrderItem = typeof coupangOrderItems.$inferSelect;
export type NewCoupangOrderItem = typeof coupangOrderItems.$inferInsert;
export type SyncState = typeof syncState.$inferSelect;
export type Cafe24Order = typeof cafe24Orders.$inferSelect;
export type NewCafe24Order = typeof cafe24Orders.$inferInsert;
export type Cafe24Token = typeof cafe24Tokens.$inferSelect;
export type NaverAdDaily = typeof naverAdDaily.$inferSelect;
export type NewNaverAdDaily = typeof naverAdDaily.$inferInsert;
export type NaverDisplayAdDaily = typeof naverDisplayAdDaily.$inferSelect;
export type NewNaverDisplayAdDaily = typeof naverDisplayAdDaily.$inferInsert;

export type ChartView = typeof chartViews.$inferSelect;
export type NewChartView = typeof chartViews.$inferInsert;
