/**
 * Daily rollup into daily_stats. Metric semantics (the admin UI computes the same live for "today"):
 *
 * - Day bucket:   (events.received_at AT TIME ZONE 'Asia/Seoul')::date
 * - visitors:     count(distinct visitor_id) over events in the bucket/dimension
 * - sessions:     count(distinct session_id)
 * - pageviews:    count of event_type = 'page_view'
 * - product_views / add_to_carts / checkouts / orders:
 *                 count of 'product_view' / 'add_to_cart' / 'begin_checkout' / 'purchase' events
 * - revenue:      sum((props->>'revenue')::numeric) over 'purchase' events
 *
 * Dimensions (key):
 *   all -> 'all'; channel -> sessions.channel of the event's session (last touch, 'Direct' if unknown);
 *   page_type; device_type; inapp ('none' when null); region ('country:region');
 *   campaign -> sessions.campaign (null skipped); link -> links.id via sessions.link_click_id -> link_clicks.link_id;
 *   product -> props.product_no of product_view/add_to_cart events, and each purchase item
 *   (for purchase items: orders = purchases containing the product, revenue = price * quantity).
 * Idempotent: rows for the date are deleted and re-inserted in one transaction.
 */
import { eq, lt, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { dailyStats, events, linkClicks } from '@/db/schema';
import { RAW_RETENTION_DAYS } from '@/lib/config';

const METRICS = sql`
  count(distinct visitor_id)::int AS visitors,
  count(distinct session_id)::int AS sessions,
  (count(*) FILTER (WHERE event_type = 'page_view'))::int AS pageviews,
  (count(*) FILTER (WHERE event_type = 'product_view'))::int AS product_views,
  (count(*) FILTER (WHERE event_type = 'add_to_cart'))::int AS add_to_carts,
  (count(*) FILTER (WHERE event_type = 'begin_checkout'))::int AS checkouts,
  (count(*) FILTER (WHERE event_type = 'purchase'))::int AS orders,
  coalesce(sum(rev) FILTER (WHERE event_type = 'purchase'), 0) AS revenue`;

const NUM = (expr: string) => `CASE WHEN ${expr} ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::numeric END`;

export async function rollupDay(db: Db, dateKst: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKst)) throw new Error(`bad date: ${dateKst}`);
  await db.transaction(async (tx) => {
    await tx.delete(dailyStats).where(eq(dailyStats.date, dateKst));

    await tx.execute(sql`
      INSERT INTO daily_stats (date, dimension, key, visitors, sessions, pageviews, product_views, add_to_carts, checkouts, orders, revenue)
      WITH ev AS (
        SELECT e.visitor_id, e.session_id, e.event_type, e.page_type, e.device_type, e.inapp, e.country, e.region,
               coalesce(s.channel, e.channel, 'Direct') AS s_channel, s.campaign AS s_campaign,
               lc.link_id::text AS s_link,
               ${sql.raw(NUM(`e.props->>'revenue'`))} AS rev
        FROM events e
        LEFT JOIN sessions s ON s.session_id = e.session_id
        LEFT JOIN link_clicks lc ON lc.id = s.link_click_id
        WHERE (e.received_at AT TIME ZONE 'Asia/Seoul')::date = ${dateKst}::date
      )
      SELECT ${dateKst}::date, dim, key, ${METRICS}
      FROM ev CROSS JOIN LATERAL (VALUES
        ('all', 'all'),
        ('channel', s_channel),
        ('page_type', coalesce(page_type, 'other')),
        ('device_type', coalesce(device_type, 'desktop')),
        ('inapp', coalesce(inapp, 'none')),
        ('region', coalesce(country, '??') || ':' || coalesce(region, '')),
        ('campaign', s_campaign),
        ('link', s_link)
      ) AS d(dim, key)
      WHERE key IS NOT NULL
      GROUP BY dim, key
    `);

    await tx.execute(sql`
      INSERT INTO daily_stats (date, dimension, key, visitors, sessions, pageviews, product_views, add_to_carts, checkouts, orders, revenue)
      WITH base AS (
        SELECT e.visitor_id, e.session_id, e.event_type, e.props
        FROM events e
        WHERE (e.received_at AT TIME ZONE 'Asia/Seoul')::date = ${dateKst}::date
          AND e.event_type IN ('product_view', 'add_to_cart', 'purchase')
      ),
      prod AS (
        SELECT visitor_id, session_id, event_type, props->>'product_no' AS key, NULL::numeric AS rev
        FROM base WHERE event_type IN ('product_view', 'add_to_cart')
        UNION ALL
        SELECT b.visitor_id, b.session_id, b.event_type, it->>'product_no',
               coalesce(${sql.raw(NUM(`it->>'price'`))}, 0) * coalesce(${sql.raw(NUM(`it->>'quantity'`))}, 1)
        FROM base b, LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(b.props->'items') = 'array' THEN b.props->'items' ELSE '[]'::jsonb END
        ) AS it
        WHERE b.event_type = 'purchase'
      )
      SELECT ${dateKst}::date, 'product', key, ${METRICS}
      FROM prod WHERE key IS NOT NULL AND key <> ''
      GROUP BY key
    `);
  });
}

export async function purgeOld(db: Db, now = new Date()): Promise<{ events: number; linkClicks: number }> {
  const cutoff = new Date(now.getTime() - RAW_RETENTION_DAYS * 86400_000);
  const e = await db.delete(events).where(lt(events.receivedAt, cutoff)).returning({ id: events.id });
  const c = await db.delete(linkClicks).where(lt(linkClicks.clickedAt, cutoff)).returning({ id: linkClicks.id });
  return { events: e.length, linkClicks: c.length };
}
