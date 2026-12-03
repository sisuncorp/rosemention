import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDb, isPostgresUrl, runMigrations } from '../src/db/client';
import { events, linkClicks, links, sessions, visitors, type NewEvent, type NewLinkClick, type NewSession } from '../src/db/schema';
import { env } from '../src/lib/config';

const DAYS = 14;
const force = process.argv.includes('--force');

// Small deterministic PRNG so demo data is stable between runs.
let seed = 20261014;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
function weighted<T extends { w: number }>(arr: readonly T[]): T {
  const total = arr.reduce((s, x) => s + x.w, 0);
  let r = rnd() * total;
  for (const x of arr) if ((r -= x.w) <= 0) return x;
  return arr[arr.length - 1];
}

const PRODUCTS = [
  { product_no: '45', product_name: '카라멜 소파 01', price: 31500, w: 40 },
  { product_no: '46', product_name: '라운드 원목 테이블', price: 28000, w: 22 },
  { product_no: '52', product_name: '패브릭 1인 체어', price: 36000, w: 16 },
  { product_no: '58', product_name: '쿠션 세트', price: 24500, w: 12 },
  { product_no: '61', product_name: '침실 수납장', price: 59000, w: 10 },
];
const CHANNELS = [
  { channel: 'Naver 검색', inapp: null, device: 0.55, conv: 0.03, w: 22, medium: 'organic', source: 'naver' },
  { channel: 'Direct', inapp: null, device: 0.5, conv: 0.035, w: 20, medium: null, source: null },
  { channel: 'Instagram(인앱)', inapp: 'Instagram', device: 1, conv: 0.012, w: 14, medium: 'social', source: 'instagram' },
  { channel: '카카오톡(인앱)', inapp: 'KakaoTalk', device: 1, conv: 0.02, w: 12, medium: 'messenger', source: 'kakao' },
  { channel: 'Meta 광고', inapp: 'Instagram', device: 1, conv: 0.015, w: 9, medium: 'paid_social', source: 'meta' },
  { channel: 'Naver 광고', inapp: null, device: 0.7, conv: 0.025, w: 8, medium: 'cpc', source: 'naver' },
  { channel: 'Google 검색', inapp: null, device: 0.5, conv: 0.02, w: 6, medium: 'organic', source: 'google' },
  { channel: 'Naver 블로그', inapp: 'NaverApp', device: 0.9, conv: 0.018, w: 5, medium: 'blog', source: 'naver' },
  { channel: 'Instagram', inapp: null, device: 1, conv: 0.02, w: 4, medium: 'social', source: 'instagram' },
] as const;
const REGIONS = [
  { r: '서울', w: 30 }, { r: '경기', w: 28 }, { r: '부산', w: 8 }, { r: '인천', w: 7 },
  { r: '대구', w: 5 }, { r: '대전', w: 4 }, { r: '광주', w: 3 }, { r: '충남', w: 3 },
].map((x) => ({ ...x, w: x.w }));
const HOUR_W = [1, 1, 0.5, 0.5, 0.5, 1, 2, 4, 5, 6, 6, 6, 7, 6, 6, 6, 6, 7, 8, 10, 12, 12, 8, 3];

const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const INAPP_UA: Record<string, string> = {
  Instagram: MOBILE_UA.replace('Mobile/15E148', 'Mobile/15E148 Instagram 330.0.0.0'),
  KakaoTalk: MOBILE_UA.replace('Safari/604.1', 'KAKAOTALK 10.8.0'),
  NaverApp: MOBILE_UA.replace('Safari/604.1', 'NAVER(inapp; search; 1000; 12.0)'),
};

const kstDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d);

async function main() {
  const { databaseUrl, pgliteDir } = env();
  if (isPostgresUrl(databaseUrl) && !force) {
    console.error('DATABASE_URL is a postgres URL. Refusing to wipe tables without --force.');
    process.exit(1);
  }
  console.warn(`WARNING: this TRUNCATES events, sessions, visitors, links, link_clicks, daily_stats in ${isPostgresUrl(databaseUrl) ? 'the postgres database' : pgliteDir}.`);
  await runMigrations();
  const db = getDb();
  await db.execute(sql`truncate table events, sessions, visitors, link_clicks, links, daily_stats restart identity cascade`);

  const now = new Date();
  const demoLinks = await db
    .insert(links)
    .values([
      { code: 'insta01', name: '인스타 프로필 링크', destinationUrl: 'https://www.rosamansion.com/product/45', channel: 'Instagram', utmSource: 'instagram', utmMedium: 'social', utmCampaign: 'profile_oct' },
      { code: 'kakao01', name: '카카오톡 채널 공지', destinationUrl: 'https://www.rosamansion.com/', channel: '카카오톡', utmSource: 'kakao', utmMedium: 'messenger', utmCampaign: 'notice_oct' },
      { code: 'blog001', name: '네이버 블로그 체험단', destinationUrl: 'https://www.rosamansion.com/product/52', channel: 'Naver 블로그', utmSource: 'naver', utmMedium: 'blog', utmCampaign: 'review_oct' },
    ])
    .returning();

  const evRows: NewEvent[] = [];
  const sessRows: NewSession[] = [];
  const clickRows: NewLinkClick[] = [];
  const visitorMap = new Map<string, { id: string; first: Date; last: Date; count: number; channel: string; inapp: string | null; source: string | null; medium: string | null; linkClick: string | null }>();
  const pool: string[] = [];
  let orderSeq = 100000;

  for (let back = DAYS - 1; back >= 0; back--) {
    const dayStart = new Date(`${kstDate(new Date(now.getTime() - back * 86_400_000))}T00:00:00+09:00`);
    const weekday = dayStart.getUTCDay();
    const base = 90 + (weekday === 0 || weekday === 6 ? 25 : 0) + Math.floor(rnd() * 40) + (DAYS - back) * 2;
    for (let i = 0; i < base; i++) {
      const hour = weighted(HOUR_W.map((w, h) => ({ w, h }))).h;
      const startedAt = new Date(dayStart.getTime() + hour * 3_600_000 + Math.floor(rnd() * 3_600_000));
      if (startedAt > now) continue;
      const ch = weighted(CHANNELS);
      const isMobile = rnd() < ch.device;
      const fromLink = ch.channel === 'Instagram' || (ch.channel === '카카오톡(인앱)' && rnd() < 0.3) || (ch.channel === 'Naver 블로그' && rnd() < 0.5);
      let link: (typeof demoLinks)[number] | null = null;
      let clickId: string | null = null;
      if (fromLink) {
        link = ch.channel === 'Instagram' ? demoLinks[0] : ch.channel === 'Naver 블로그' ? demoLinks[2] : demoLinks[1];
        clickId = randomUUID();
        clickRows.push({ id: clickId, linkId: link.id, clickedAt: new Date(startedAt.getTime() - 2000), isBot: false, deviceType: isMobile ? 'mobile' : 'desktop', inapp: ch.inapp });
      }
      if (rnd() < 0.04 && link) clickRows.push({ linkId: link.id, clickedAt: startedAt, isBot: true, userAgent: 'kakaotalk-scrap/1.0' });

      // visitor
      const reuse = pool.length > 20 && rnd() < 0.25;
      const vid = reuse ? pick(pool) : randomUUID();
      let v = visitorMap.get(vid);
      const isNew = !v;
      if (!v) {
        v = { id: vid, first: startedAt, last: startedAt, count: 0, channel: ch.channel, inapp: ch.inapp, source: ch.source, medium: ch.medium, linkClick: clickId };
        visitorMap.set(vid, v);
        pool.push(vid);
      }
      v.count += 1;
      v.last = startedAt;

      const sid = randomUUID();
      const region = weighted(REGIONS).r;
      const ua = ch.inapp && INAPP_UA[ch.inapp] ? INAPP_UA[ch.inapp] : isMobile ? MOBILE_UA : DESKTOP_UA;
      const common = {
        visitorId: vid, sessionId: sid, isNewVisitor: isNew, visitCount: v.count,
        channel: ch.channel, inapp: ch.inapp, linkClickId: clickId,
        utmSource: link?.utmSource ?? (ch.medium === 'cpc' || ch.medium === 'paid_social' ? ch.source : null),
        utmMedium: link?.utmMedium ?? (ch.medium === 'cpc' || ch.medium === 'paid_social' ? ch.medium : null),
        utmCampaign: link?.utmCampaign ?? (ch.channel === 'Meta 광고' ? 'meta_sale_oct' : ch.channel === 'Naver 광고' ? 'brand_kw' : null),
        referrerHost: ch.channel.startsWith('Naver') ? 'search.naver.com' : null,
        deviceType: isMobile ? 'mobile' : 'desktop', os: isMobile ? 'iOS' : 'Windows', osVersion: isMobile ? '17.5' : '10',
        browser: isMobile ? 'Mobile Safari' : 'Chrome', browserVersion: isMobile ? '17.5' : '126',
        userAgent: ua, country: 'KR', region, ipHash: randomUUID().slice(0, 16),
      };

      let t = startedAt.getTime();
      const tick = () => new Date((t += 5000 + Math.floor(rnd() * 60_000)));
      const push = (eventType: string, pageType: string, path: string, props: Record<string, unknown> | null, at: Date) =>
        evRows.push({ ...common, eventType, receivedAt: at, occurredAt: at, pageType, path, url: `https://www.rosamansion.com${path}`, title: null, props });

      push('page_view', 'main', '/', null, new Date(t));
      let pageviews = 1;
      let purchased = false;
      let revenue = 0;
      if (rnd() < 0.55) {
        push('page_view', 'category', '/product/list.html?cate_no=24', null, tick());
        push('product_list_view', 'category', '/product/list.html?cate_no=24', { cate_no: 24 }, tick());
        pageviews++;
      }
      if (rnd() < 0.6) {
        const nProd = 1 + Math.floor(rnd() * 3);
        const cart: typeof PRODUCTS = [];
        for (let k = 0; k < nProd; k++) {
          const p = weighted(PRODUCTS);
          const props = { product_no: p.product_no, product_name: p.product_name, price: p.price };
          push('page_view', 'product', `/product/detail.html?product_no=${p.product_no}`, null, tick());
          push('product_view', 'product', `/product/detail.html?product_no=${p.product_no}`, props, tick());
          pageviews++;
          if (rnd() < 0.28) {
            push('add_to_cart', 'product', `/product/detail.html?product_no=${p.product_no}`, { ...props, quantity: 1 }, tick());
            cart.push(p);
          }
        }
        if (cart.length && rnd() < 0.6) {
          push('page_view', 'cart', '/order/basket.html', null, tick());
          push('page_view', 'checkout', '/order/orderform.html', null, tick());
          push('begin_checkout', 'checkout', '/order/orderform.html', null, tick());
          pageviews += 2;
          const buy = rnd() < Math.min(0.9, (ch.conv / 0.03) * 0.3 + 0.1) ? cart : [];
          if (buy.length) {
            const items = buy.map((p) => ({ product_no: p.product_no, product_name: p.product_name, price: p.price, quantity: 1 }));
            revenue = items.reduce((s, i) => s + i.price, 0);
            push('page_view', 'order_complete', '/order/order_result.html', null, tick());
            push('purchase', 'order_complete', '/order/order_result.html', { order_id: `20261014-${orderSeq++}`, revenue, items }, tick());
            pageviews++;
            purchased = true;
          }
        }
      }
      sessRows.push({
        sessionId: sid, visitorId: vid, startedAt, lastSeenAt: new Date(t), landingPath: '/',
        channel: ch.channel, source: common.utmSource ?? ch.source, medium: common.utmMedium ?? ch.medium, campaign: common.utmCampaign,
        inapp: ch.inapp, linkClickId: clickId, referrerHost: common.referrerHost, pageviews, isNewVisitor: isNew,
        hasPurchase: purchased, revenue: String(revenue),
      });
    }
  }

  const chunk = async <T,>(rows: T[], size: number, fn: (c: T[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
  };
  await chunk(clickRows, 500, (c) => db.insert(linkClicks).values(c));
  await chunk(
    [...visitorMap.values()].map((v) => ({
      visitorId: v.id, firstSeenAt: v.first, lastSeenAt: v.last, visitCount: v.count,
      firstChannel: v.channel, firstSource: v.source, firstMedium: v.medium, firstInapp: v.inapp, firstLinkClickId: v.linkClick,
    })),
    500,
    (c) => db.insert(visitors).values(c),
  );
  await chunk(sessRows, 500, (c) => db.insert(sessions).values(c));
  await chunk(evRows, 400, (c) => db.insert(events).values(c));

  console.log(`seeded ${evRows.length} events, ${sessRows.length} sessions, ${visitorMap.size} visitors, ${clickRows.length} link clicks, ${demoLinks.length} links (${DAYS} days)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
