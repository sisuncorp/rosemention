import type { Db } from '@/db/client';
import { events, sessions, visitors, type NewEvent } from '@/db/schema';

export const kst = (s: string) => new Date(`${s}+09:00`);

type Ev = Partial<NewEvent> & { eventType: string; receivedAt: Date; visitorId: string; sessionId: string };

/** Small deterministic dataset. "Now" for tests is 2026-10-14 12:00 KST. */
export async function seedFixture(db: Db) {
  const p45 = { product_no: '45', product_name: '참든 숨쉬는 유기농 야채수', price: 31500 };
  const ev = (e: Ev): NewEvent => ({ channel: null, deviceType: 'mobile', ...e });
  const mk = (v: string, s: string, ch: string, inapp: string | null) => ({ visitorId: v, sessionId: s, channel: ch, inapp });

  const rows: NewEvent[] = [
    // s1 / v1: Naver 검색, full funnel + purchase A1 (10-14)
    ...[
      ['page_view', '2026-10-14T10:00:00', {}],
      ['product_view', '2026-10-14T10:01:00', p45],
      ['add_to_cart', '2026-10-14T10:02:00', p45],
      ['begin_checkout', '2026-10-14T10:03:00', {}],
      ['purchase', '2026-10-14T10:04:00', { order_id: 'A1', revenue: 31500, items: [p45] }],
    ].map(([t, at, props]) =>
      ev({ ...mk('v1', 's1', 'Naver 검색', null), eventType: t as string, receivedAt: kst(at as string), url: 'https://www.rosamansion.com/product/45', props: props as Record<string, unknown>, pageType: 'product' }),
    ),
    // s2 / v2: Instagram in-app, views only (10-14)
    ev({ ...mk('v2', 's2', 'Instagram(인앱)', 'Instagram'), eventType: 'page_view', receivedAt: kst('2026-10-14T11:00:00'), deviceType: 'desktop', region: '서울', pageType: 'main' }),
    ev({ ...mk('v2', 's2', 'Instagram(인앱)', 'Instagram'), eventType: 'product_view', receivedAt: kst('2026-10-14T11:01:00'), deviceType: 'desktop', region: '서울', props: p45 }),
    // s3 / v3: Naver 검색 page view (10-13)
    ev({ ...mk('v3', 's3', 'Naver 검색', null), eventType: 'page_view', receivedAt: kst('2026-10-13T09:00:00'), pageType: 'main' }),
    // s4 / v1: Direct, full funnel + purchase A2 (10-13)
    ...[
      ['page_view', '2026-10-13T20:00:00', {}],
      ['product_view', '2026-10-13T20:01:00', p45],
      ['add_to_cart', '2026-10-13T20:02:00', p45],
      ['begin_checkout', '2026-10-13T20:03:00', {}],
      ['purchase', '2026-10-13T20:04:00', { order_id: 'A2', revenue: 10000, items: [p45] }],
    ].map(([t, at, props]) =>
      ev({ ...mk('v1', 's4', 'Direct', null), eventType: t as string, receivedAt: kst(at as string), props: props as Record<string, unknown> }),
    ),
    // s5 / v4: previous period (10-12) purchase 20000
    ev({ ...mk('v4', 's5', 'Naver 검색', null), eventType: 'page_view', receivedAt: kst('2026-10-12T09:00:00') }),
    ev({ ...mk('v4', 's5', 'Naver 검색', null), eventType: 'purchase', receivedAt: kst('2026-10-12T09:05:00'), props: { order_id: 'A0', revenue: 20000 } }),
  ];
  await db.insert(events).values(rows);

  const sess = (id: string, v: string, ch: string, inapp: string | null, at: string, extra = {}) => ({
    sessionId: id, visitorId: v, channel: ch, inapp, startedAt: kst(at), lastSeenAt: kst(at), ...extra,
  });
  await db.insert(sessions).values([
    sess('s1', 'v1', 'Naver 검색', null, '2026-10-14T10:00:00', { hasPurchase: true, revenue: '31500' }),
    sess('s2', 'v2', 'Instagram(인앱)', 'Instagram', '2026-10-14T11:00:00'),
    sess('s3', 'v3', 'Naver 검색', null, '2026-10-13T09:00:00'),
    sess('s4', 'v1', 'Direct', null, '2026-10-13T20:00:00', { hasPurchase: true, revenue: '10000' }),
    sess('s5', 'v4', 'Naver 검색', null, '2026-10-12T09:00:00', { hasPurchase: true, revenue: '20000' }),
  ]);
  await db.insert(visitors).values([
    { visitorId: 'v1', firstChannel: 'Naver 검색' },
    { visitorId: 'v2', firstChannel: 'Instagram(인앱)', firstInapp: 'Instagram' },
    { visitorId: 'v3', firstChannel: 'Instagram(인앱)', firstInapp: 'Instagram' },
    { visitorId: 'v4', firstChannel: 'Naver 검색' },
  ]);
}

export const NOW = kst('2026-10-14T12:00:00');
