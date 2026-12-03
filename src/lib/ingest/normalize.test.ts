import { describe, expect, it } from 'vitest';
import { hashIp, normalizeBatch, type NormalizeCtx } from './normalize';
import { EnvelopeSchema } from './schema';

const KAKAO_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.0.0';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const now = new Date('2026-10-14T03:00:00Z');
const ctx = (over: Partial<NormalizeCtx> = {}): NormalizeCtx => ({
  ua: CHROME_UA,
  ipHash: 'h',
  country: 'KR',
  region: '11',
  now,
  links: new Map(),
  ...over,
});
const env = (events: unknown[], over: Record<string, unknown> = {}) =>
  EnvelopeSchema.parse({ v: 1, vid: 'visitor-12345', sid: 'session-12345', events, ...over });
const ev = (url: string, over: Record<string, unknown> = {}) => ({
  t: 'page_view',
  ts: now.getTime(),
  url,
  ...over,
});

function run(events: unknown[], c: Partial<NormalizeCtx> = {}, e: Record<string, unknown> = {}) {
  return normalizeBatch(env(events, e), events, ctx(c));
}

describe('normalizeBatch channel', () => {
  it('utm in url is a touch', () => {
    const b = run([ev('https://www.rosamansion.com/?utm_source=instagram&utm_medium=social&utm_campaign=oct')]);
    expect(b.events[0].row.channel).toBe('Instagram');
    expect(b.events[0].isTouch).toBe(true);
    expect(b.events[0].row.utmCampaign).toBe('oct');
    expect(b.touch?.attr.campaign).toBe('oct');
  });

  it('fbclid -> Meta 광고 with click ids stored', () => {
    const b = run([ev('https://www.rosamansion.com/?fbclid=abc')]);
    expect(b.events[0].row.channel).toBe('Meta 광고');
    expect(b.events[0].row.clickIds).toEqual({ fbclid: 'abc' });
  });

  it('KakaoTalk in-app with empty referrer', () => {
    const b = run([ev('https://www.rosamansion.com/')], { ua: KAKAO_UA });
    expect(b.events[0].row.channel).toBe('카카오톡(인앱)');
    expect(b.events[0].row.inapp).toBe('KakaoTalk');
    expect(b.events[0].isTouch).toBe(false);
    expect(b.events[0].row.deviceType).toBe('mobile');
  });

  it('external referrer is a touch', () => {
    const b = run([ev('https://www.rosamansion.com/', { ref: 'https://search.naver.com/search.naver?query=x' })]);
    expect(b.events[0].row.channel).toBe('Naver 검색');
    expect(b.events[0].isTouch).toBe(true);
    expect(b.events[0].row.referrerHost).toBe('search.naver.com');
  });

  it('PG referrer is ignored and last touch is kept', () => {
    const lt = { utm: { source: 'kakao', medium: 'social' }, ref: null, landing: 'https://www.rosamansion.com/', ts: 1 };
    const b = run([ev('https://www.rosamansion.com/order/order_result.html', { ref: 'https://pg.inicis.com/x' })], {}, { lt });
    expect(b.events[0].isTouch).toBe(false);
    expect(b.events[0].row.channel).toBe('카카오톡');
    expect(b.touch).toBeNull();
  });

  it('own domain referrer is ignored -> Direct without lt', () => {
    const b = run([ev('https://www.rosamansion.com/a', { ref: 'https://www.rosamansion.com/' })]);
    expect(b.events[0].row.channel).toBe('Direct');
    expect(b.events[0].isTouch).toBe(false);
  });

  it('later pages keep lt channel even in in-app browser', () => {
    const lt = { utm: { source: 'naver', medium: 'cpc' }, landing: 'x', ts: 1 };
    const b = run([ev('https://www.rosamansion.com/p')], { ua: KAKAO_UA }, { lt });
    expect(b.events[0].row.channel).toBe('Naver 광고');
  });

  it('_lid resolves link channel', () => {
    const lid = '11111111-1111-4111-8111-111111111111';
    const b = run([ev(`https://www.rosamansion.com/?_lid=${lid}&utm_source=x`)], {
      links: new Map([[lid, { channel: '문자메시지' }]]),
    });
    expect(b.events[0].row.channel).toBe('문자메시지');
    expect(b.events[0].row.linkClickId).toBe(lid);
  });
});

describe('normalizeBatch misc', () => {
  it('derives page_type and path, drops invalid events, strips hash', () => {
    const b = run([
      ev('https://www.rosamansion.com/product/x/45/category/1/#top'),
      { t: 'nope', ts: 1, url: 'x' },
      ev('https://www.rosamansion.com/order/orderform.html', { t: 'begin_checkout' }),
      'garbage',
    ]);
    expect(b.events.map((e) => e.row.pageType)).toEqual(['product', 'checkout']);
    expect(b.dropped).toBe(2);
    expect(b.events[0].row.url).not.toContain('#');
  });

  it('drops purchase without order_id and cleans purchase props', () => {
    const b = run([
      ev('https://www.rosamansion.com/order/order_result.html', { t: 'purchase', props: {} }),
      ev('https://www.rosamansion.com/order/order_result.html', {
        t: 'purchase',
        props: { order_id: 123, revenue: '31,500원', items: [{ product_no: 45, price: '31500', quantity: 2 }] },
      }),
    ]);
    expect(b.events).toHaveLength(1);
    expect(b.events[0].row.props).toMatchObject({ order_id: '123', revenue: 31500 });
  });

  it('purchase with unknown revenue keeps revenue null (not 0)', () => {
    const b = run([
      ev('https://www.rosamansion.com/order/order_result.html', { t: 'purchase', props: { order_id: 'N1', revenue: null } }),
      ev('https://www.rosamansion.com/order/order_result.html', { t: 'purchase', props: { order_id: 'N2' } }),
    ]);
    expect(b.events).toHaveLength(2);
    for (const e of b.events) expect((e.row.props as { revenue: unknown }).revenue).toBeNull();
  });

  it('oversized purchase props keep order_id and revenue and shrink items instead of dropping the purchase', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ product_no: i, product_name: '상품'.repeat(80), price: 1000, quantity: 1 }));
    const b = run([
      ev('https://www.rosamansion.com/order/order_result.html', { t: 'purchase', props: { order_id: 'BIG1', revenue: 99000, items, note: 'x'.repeat(500) } }),
    ]);
    expect(b.dropped).toBe(0);
    expect(b.events).toHaveLength(1);
    const props = b.events[0].row.props as { order_id: string; revenue: number; items: { product_name: string }[]; note?: string };
    expect(props.order_id).toBe('BIG1');
    expect(props.revenue).toBe(99000);
    expect(props.note).toBeUndefined();
    expect(props.items.length).toBeGreaterThan(0);
    expect(props.items.length).toBeLessThan(40);
    expect(props.items[0].product_name.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(props).length).toBeLessThanOrEqual(2048);
  });

  it('truncates at 30 events', () => {
    const many = Array.from({ length: 60 }, () => ev('https://www.rosamansion.com/'));
    expect(run(many).events).toHaveLength(30);
  });

  it('props over 2048 serialized chars are discarded; at the limit they are kept', () => {
    const big = run([ev('https://www.rosamansion.com/p', { t: 'product_view', props: { x: 'a'.repeat(2100) } })]);
    expect(big.events[0].row.props).toBeNull();
    const ok = run([ev('https://www.rosamansion.com/p', { t: 'product_view', props: { x: 'a'.repeat(2000) } })]);
    expect(ok.events[0].row.props).toMatchObject({ x: 'a'.repeat(2000) });
  });
});

describe('hashIp', () => {
  it('is deterministic per KST day and changes across days', () => {
    const a = hashIp('1.2.3.4', 's', new Date('2026-10-14T01:00:00Z'));
    expect(hashIp('1.2.3.4', 's', new Date('2026-10-14T10:00:00Z'))).toBe(a);
    expect(hashIp('1.2.3.4', 's', new Date('2026-10-14T16:00:00Z'))).not.toBe(a); // 01:00 KST next day
    expect(hashIp('1.2.3.5', 's', new Date('2026-10-14T01:00:00Z'))).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});
