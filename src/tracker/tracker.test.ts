// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.rosamansion.com/"}
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ENDPOINT = 'https://app.example.com/api/collect';

const readBlob = (b: Blob) =>
  new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsText(b);
  });

function resetEnv(url = 'https://www.rosamansion.com/') {
  localStorage.clear();
  sessionStorage.clear();
  for (const c of document.cookie.split('; ')) {
    const n = c.split('=')[0];
    if (n) document.cookie = `${n}=; max-age=0; path=/; domain=.rosamansion.com`;
  }
  history.replaceState(null, '', url);
  vi.resetModules();
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).__cdnTracker;
  delete (window as unknown as Record<string, unknown>).CDN_ORDER;
  delete (window as unknown as Record<string, unknown>).iProductNo;
  document.body.innerHTML = '';
}

beforeEach(() => resetEnv());

describe('ids', () => {
  it('persists visitor id and restores from localStorage when cookie is missing', async () => {
    const ids = await import('./ids');
    const id = ids.getVisitorId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids.getVisitorId()).toBe(id);
    document.cookie = 'cdn_vid=; max-age=0; path=/; domain=.rosamansion.com';
    expect(ids.readCookie('cdn_vid')).toBeNull();
    expect(ids.getVisitorId()).toBe(id);
    expect(ids.readCookie('cdn_vid')).toBe(id); // cookie restored
  });

  it('restores from cookie when localStorage is cleared', async () => {
    const ids = await import('./ids');
    const id = ids.getVisitorId();
    localStorage.clear();
    expect(ids.getVisitorId()).toBe(id);
    expect(localStorage.getItem('cdn_vid')).toBe(id);
  });

  it('rolls the session after 30 minutes and on forceNew; counts visits', async () => {
    const ids = await import('./ids');
    const t = 1_700_000_000_000;
    const a = ids.touchSession(t);
    expect(a).toMatchObject({ sessionStart: true, visitCount: 1 });
    const b = ids.touchSession(t + 10 * 60_000);
    expect(b).toMatchObject({ sid: a.sid, sessionStart: false, visitCount: 1 });
    const c = ids.touchSession(t + 10 * 60_000 + 31 * 60_000);
    expect(c.sid).not.toBe(a.sid);
    expect(c).toMatchObject({ sessionStart: true, visitCount: 2 });
    const d = ids.touchSession(t + 41 * 60_000 + 1000, true);
    expect(d.sid).not.toBe(c.sid);
    expect(d.visitCount).toBe(3);
  });

  it('new session when a different campaign arrival comes in, not on reload', async () => {
    const ids = await import('./ids');
    const at = await import('./attribution');
    const a1 = at.buildArrival('https://www.rosamansion.com/?utm_source=ig', '', 1);
    expect(at.isNewCampaignArrival(a1)).toBe(true);
    at.updateAttribution(a1);
    expect(at.isNewCampaignArrival(a1)).toBe(false);
    const a2 = at.buildArrival('https://www.rosamansion.com/?utm_source=kakao', '', 2);
    expect(at.isNewCampaignArrival(a2)).toBe(true);
    expect(at.isNewCampaignArrival(at.buildArrival('https://www.rosamansion.com/', '', 3))).toBe(false);
    expect(ids).toBeTruthy();
  });
});

describe('attribution', () => {
  it('first touch never overwritten; last touch only by non-direct', async () => {
    const at = await import('./attribution');
    const first = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/?utm_source=ig&utm_medium=social', '', 1));
    expect(first.ft.utm.source).toBe('ig');
    expect(first.lt.utm.source).toBe('ig');

    // direct arrival (no params, no referrer)
    let r = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/a', '', 2));
    expect(r.lt.utm.source).toBe('ig');
    // ignored referrers (own site / PG)
    r = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/b', 'https://www.rosamansion.com/a', 3));
    expect(r.lt.utm.source).toBe('ig');
    r = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/c', 'https://stdpay.inicis.com/x', 4));
    expect(r.lt.utm.source).toBe('ig');

    // non-direct: external referrer
    r = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/d', 'https://search.naver.com/search?q=x', 5));
    expect(r.lt.ref).toBe('https://search.naver.com/search?q=x');
    expect(r.ft.utm.source).toBe('ig');
    // non-direct: click id
    r = at.updateAttribution(at.buildArrival('https://www.rosamansion.com/e?gclid=zz', '', 6));
    expect(r.lt.clickIds).toEqual({ gclid: 'zz' });
    expect(r.ft.utm.source).toBe('ig');
    expect(at.getTouches().ft?.ts).toBe(1);
  });
});

describe('queue', () => {
  const env = () => ({
    v: 1 as const, vid: 'v', sid: 's', isNewVisitor: true, visitCount: 1, sessionStart: true, ft: null, lt: null,
  });
  const ev = (n: number) => ({ t: 'page_view' as const, ts: n, url: 'https://www.rosamansion.com/' });

  it('flushes at 10 events via sendBeacon with text/plain blob and correct shape', async () => {
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { createQueue } = await import('./queue');
    const q = createQueue(ENDPOINT, env);
    for (let i = 0; i < 9; i++) q.push(ev(i));
    expect(beacon).not.toHaveBeenCalled();
    q.push(ev(9));
    expect(beacon).toHaveBeenCalledTimes(1);
    const [url, blob] = beacon.mock.calls[0] as unknown as [string, Blob];
    expect(url).toBe(ENDPOINT);
    expect(blob.type).toBe('text/plain');
    const body = JSON.parse(await readBlob(blob));
    expect(body).toMatchObject({ v: 1, vid: 'v', sid: 's', sessionStart: true, ft: null, lt: null });
    expect(body.events).toHaveLength(10);
    // next batch of same session: sessionStart false
    q.push(ev(10));
    q.flush();
    expect(JSON.parse(await readBlob((beacon.mock.calls[1] as unknown as [string, Blob])[1])).sessionStart).toBe(false);
  });

  it('flushes after 2s', async () => {
    vi.useFakeTimers();
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { createQueue } = await import('./queue');
    const q = createQueue(ENDPOINT, env);
    q.push(ev(1));
    vi.advanceTimersByTime(1900);
    expect(beacon).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it('splits batches by serialized size (<= ~48KB each) without losing events', async () => {
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { createQueue, MAX_BATCH_BYTES } = await import('./queue');
    const q = createQueue(ENDPOINT, env);
    const big = (n: number) => ({ ...ev(n), title: '가'.repeat(5000) }); // ~15KB each in UTF-8
    for (let i = 0; i < 9; i++) q.push(big(i));
    q.flush();
    expect(beacon.mock.calls.length).toBeGreaterThan(1);
    let total = 0;
    for (const call of beacon.mock.calls as unknown as [string, Blob][]) {
      const blob = call[1];
      expect(blob.size).toBeLessThanOrEqual(MAX_BATCH_BYTES);
      total += JSON.parse(await readBlob(blob)).events.length;
    }
    expect(total).toBe(9);
  });

  it('caps a batch at 30 events and sends the rest in following batches', async () => {
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { createQueue } = await import('./queue');
    const q = createQueue(ENDPOINT, env);
    for (let i = 0; i < 70; i++) q.push(ev(i));
    q.flush();
    const sizes: number[] = [];
    for (const call of beacon.mock.calls as unknown as [string, Blob][]) sizes.push(JSON.parse(await readBlob(call[1])).events.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(30);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(70);
  });

  it('falls back to fetch keepalive when sendBeacon is unavailable', async () => {
    Object.defineProperty(navigator, 'sendBeacon', { value: undefined, configurable: true });
    const f = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', f);
    const { createQueue } = await import('./queue');
    const q = createQueue(ENDPOINT, env);
    q.push(ev(1));
    q.flush();
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].keepalive).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('cart hooks', () => {
  it('fetch wrapper emits add_to_cart for basket URL and still calls original', async () => {
    const orig = vi.fn(() => Promise.resolve(new Response('ok')));
    window.fetch = orig as unknown as typeof fetch;
    (window as unknown as Record<string, unknown>).iProductNo = 45;
    (window as unknown as Record<string, unknown>).product_name = '참든 야채수';
    (window as unknown as Record<string, unknown>).product_price = '31500';
    const { watchCart } = await import('./cafe24');
    const got: Record<string, unknown>[] = [];
    watchCart((p) => got.push(p));
    const res = await window.fetch('/exec/front/order/basket/', { method: 'POST', body: 'product_no=45&quantity=3' });
    expect(await res.text()).toBe('ok');
    expect(orig).toHaveBeenCalledTimes(1);
    expect(got).toEqual([{ product_no: '45', product_name: '참든 야채수', price: 31500, quantity: 3 }]);
    await window.fetch('/exec/front/order/basket/', { method: 'POST', body: 'product_no=45' });
    expect(got).toHaveLength(1); // debounced within 1s
    await window.fetch('/other');
    expect(got).toHaveLength(1);
    expect(orig).toHaveBeenCalledTimes(3);
  });

  it('only counts command=add when the body has a command param (and counts when it has none)', async () => {
    const orig = vi.fn(() => Promise.resolve(new Response('ok')));
    window.fetch = orig as unknown as typeof fetch;
    const { watchCart, isAddCommand } = await import('./cafe24');
    expect(isAddCommand('command=add&product_no=1')).toBe(true);
    expect(isAddCommand('product_no=1&command=ADD')).toBe(true);
    expect(isAddCommand('command=delete&product_no=1')).toBe(false);
    expect(isAddCommand('command=modify')).toBe(false);
    expect(isAddCommand('product_no=1&quantity=2')).toBe(true);
    expect(isAddCommand(undefined)).toBe(true);
    const got: Record<string, unknown>[] = [];
    watchCart((p) => got.push(p));
    await window.fetch('/exec/front/order/basket/', { method: 'POST', body: 'command=delete&product_no=45' });
    expect(got).toHaveLength(0);
    await window.fetch('/exec/front/order/basket/', { method: 'POST', body: 'command=add&product_no=45&quantity=1' });
    expect(got).toHaveLength(1);
    expect(orig).toHaveBeenCalledTimes(2);
  });

  it('XHR wrapper emits add_to_cart and still sends the request', async () => {
    const { watchCart } = await import('./cafe24');
    const origSend = vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => undefined);
    const origOpen = vi.spyOn(XMLHttpRequest.prototype, 'open');
    vi.resetModules();
    const mod = await import('./cafe24');
    const got: Record<string, unknown>[] = [];
    mod.watchCart((p) => got.push(p));
    const x = new XMLHttpRequest();
    x.open('POST', '/exec/front/order/basket/');
    x.send('product_no=77&quantity=2');
    expect(got).toEqual([expect.objectContaining({ product_no: '77', quantity: 2 })]);
    const y = new XMLHttpRequest();
    y.open('GET', '/other');
    y.send();
    expect(got).toHaveLength(1);
    expect(origSend).toHaveBeenCalledTimes(2);
    expect(watchCart).toBeTruthy();
    expect(origOpen).toBeTruthy();
  });

  it('naver pay click emits begin_checkout', async () => {
    document.body.innerHTML = '<div id="NaverChk_Button"><a id="inner"><img></a></div><button id="other">x</button>';
    const { watchNaverPay } = await import('./cafe24');
    const got: Record<string, unknown>[] = [];
    watchNaverPay((p) => got.push(p));
    document.getElementById('other')!.click();
    expect(got).toHaveLength(0);
    document.getElementById('inner')!.click();
    expect(got).toEqual([{ method: 'naverpay' }]);
  });
});

const FIXTURE = `
<div module="Order_result">
  <div class="resultArea"><div class="resultInfo">
    <em class="orderNumber">주문번호 : 20261014-0000123</em>
    <p class="totalPrice"><span class="txtEm">총 결제 금액 : 63,000원 <span class="refer">(US $55.00)</span></span></p>
  </div></div>
  <div class="orderArea"><div module="Order_normalresultlist">
    <div class="ec-base-prdInfo"><div class="prdBox">
      <div class="thumbnail"><a href="/product/%EC%9A%94/45/category/1/display/1/"><img></a></div>
      <div class="description">
        <strong class="prdName"><a href="#">참든 숨쉬는 유기농 야채수</a></strong>
        <ul class="info"><li title="옵션"><div class="optionWrap">
          <div class="optionItem"><ul class="option"><li><strong>x</strong><div class="optionWrap"><div class="optionItem">opt</div><div class="optionItem">9개</div></div></li></ul></div>
          <div class="optionItem">2개</div>
        </div></li></ul>
        <div class="proPrice"><span>63,000원 </span><span>(US $55.00)</span></div>
      </div>
    </div></div>
  </div></div>
</div>`;

describe('purchase reader', () => {
  it('parses CDN_ORDER with formatted revenue and fills items from DOM', async () => {
    document.body.innerHTML = FIXTURE;
    (window as unknown as Record<string, unknown>).CDN_ORDER = { order_id: '20261014-0000999', revenue: '31,500원' };
    const { readOrder } = await import('./cafe24');
    const o = readOrder()!;
    expect(o.order_id).toBe('20261014-0000999');
    expect(o.revenue).toBe(31500);
    expect(o.items).toEqual([{ product_no: '45', product_name: '참든 숨쉬는 유기농 야채수', price: 31500, quantity: 2 }]);
  });

  it('DOM-only fallback', async () => {
    document.body.innerHTML = FIXTURE;
    const { readOrder } = await import('./cafe24');
    const o = readOrder()!;
    expect(o.order_id).toBe('20261014-0000123');
    expect(o.revenue).toBe(63000);
    expect(o.items[0]).toMatchObject({ product_no: '45', quantity: 2 });
    // passive: DOM untouched (the .refer element still exists)
    expect(document.querySelector('.refer')).not.toBeNull();
  });

  it('EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA and url param fallbacks; none -> null', async () => {
    const w = window as unknown as Record<string, unknown>;
    const { readOrder } = await import('./cafe24');
    expect(readOrder()).toBeNull();
    w.EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA = {
      order_id: 'A1', payed_amount: '12000', order_product: [{ product_no: 5, product_name: 'p', product_price: '6000', quantity: 2 }],
    };
    expect(readOrder()).toEqual({ order_id: 'A1', revenue: 12000, items: [{ product_no: '5', product_name: 'p', price: 6000, quantity: 2 }] });
    delete w.EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA;
    history.replaceState(null, '', '/order/order_result.html?order_id=U9');
    expect(readOrder()).toEqual({ order_id: 'U9', revenue: null, items: [] });
  });

  it('product reader prefers globals, falls back to meta/URL', async () => {
    const w = window as unknown as Record<string, unknown>;
    const { readProduct } = await import('./cafe24');
    w.iProductNo = 45;
    w.product_name = '참든 숨쉬는 유기농 야채수';
    w.product_price = '31500';
    expect(readProduct()).toMatchObject({ product_no: '45', product_name: '참든 숨쉬는 유기농 야채수', price: 31500 });
    delete w.iProductNo; delete w.product_name; delete w.product_price;
    document.head.innerHTML =
      '<meta property="og:title" content="야채수 - 장미맨숀"><meta property="product:price:amount" content="31500">';
    history.replaceState(null, '', '/product/yachae/45/category/1/');
    expect(readProduct()).toMatchObject({ product_no: '45', product_name: '야채수', price: 31500 });
  });
});

describe('purchase waits for revenue', () => {
  const setup = () => {
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    history.replaceState(null, '', '/order/order_result.html?order_id=W1');
    return beacon;
  };
  const purchases = async (beacon: ReturnType<typeof vi.fn>) => {
    vi.useRealTimers(); // FileReader needs real timers
    const out: { props: Record<string, unknown> }[] = [];
    for (const c of beacon.mock.calls as unknown as [string, Blob][]) {
      const b = JSON.parse(await readBlob(c[1]));
      out.push(...b.events.filter((e: { t: string }) => e.t === 'purchase'));
    }
    return out;
  };

  it('does not send until revenue appears, then sends it', async () => {
    vi.useFakeTimers();
    const beacon = setup();
    const { boot } = await import('./index');
    boot(ENDPOINT);
    vi.advanceTimersByTime(600);
    window.dispatchEvent(new Event('pagehide')); // page_view flushed; purchase must still be pending
    (window as unknown as Record<string, unknown>).CDN_ORDER = { order_id: 'W1', revenue: 4500 };
    vi.advanceTimersByTime(400);
    window.dispatchEvent(new Event('pagehide'));
    const p = await purchases(beacon); // exactly one purchase, with the real revenue (none sent early)
    expect(p).toHaveLength(1);
    expect(p[0].props).toMatchObject({ order_id: 'W1', revenue: 4500 });
  });

  it('after 10 retries sends with revenue null', async () => {
    vi.useFakeTimers();
    const beacon = setup();
    const { boot } = await import('./index');
    boot(ENDPOINT);
    vi.advanceTimersByTime(3500);
    window.dispatchEvent(new Event('pagehide'));
    const p = await purchases(beacon);
    expect(p).toHaveLength(1);
    expect(p[0].props).toMatchObject({ order_id: 'W1', revenue: null });
  });
});

describe('boot (end to end)', () => {
  it('sends page_view then page_leave, and dedupes purchases across loads', async () => {
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    history.replaceState(null, '', '/order/order_result.html?utm_source=ig');
    document.body.innerHTML = FIXTURE;
    const { boot } = await import('./index');
    boot(ENDPOINT);
    window.dispatchEvent(new Event('pagehide'));
    expect(beacon).toHaveBeenCalledTimes(1);
    const body = JSON.parse(await readBlob((beacon.mock.calls[0] as unknown as [string, Blob])[1]));
    const types = body.events.map((e: { t: string }) => e.t);
    expect(types).toEqual(['page_view', 'purchase', 'page_leave']);
    expect(body.events[1].props).toMatchObject({ order_id: '20261014-0000123', revenue: 63000 });
    expect(body.events[2].engagedMs).toBeGreaterThanOrEqual(0);
    expect(body.sessionStart).toBe(true);
    expect(body.lt.utm.source).toBe('ig');
    expect(body.events[0].url).toBe('https://www.rosamansion.com/order/order_result.html?utm_source=ig');

    // second load: purchase is deduped
    vi.resetModules();
    delete (window as unknown as Record<string, unknown>).__cdnTracker;
    const again = await import('./index');
    again.boot(ENDPOINT);
    window.dispatchEvent(new Event('pagehide'));
    const body2 = JSON.parse(await readBlob((beacon.mock.calls[1] as unknown as [string, Blob])[1]));
    expect(body2.events.map((e: { t: string }) => e.t)).toEqual(['page_view', 'page_leave']);
    expect(body2.sessionStart).toBe(false);
  });

  it('never throws and is silent without debug', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { boot } = await import('./index');
    expect(() => boot(ENDPOINT)).not.toThrow();
    expect(log).not.toHaveBeenCalled();
  });
});
