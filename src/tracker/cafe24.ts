import { BRAND_NAME } from '../lib/brand';
/**
 * Everything Cafe24-specific lives here (globals, DOM selectors, request URL patterns) so it can be
 * adjusted without touching the rest of the tracker. Readers are passive: no DOM mutation, and they
 * never read form fields / input values.
 */
import { lsGet, lsSet } from './ids';

type AnyObj = Record<string, unknown>;
const W = (): AnyObj => window as unknown as AnyObj;

export type Item = { product_no: string | null; product_name: string | null; price: number | null; quantity: number };
/** revenue is null when it could not be determined (the server then stores no revenue). */
export type Order = { order_id: string; revenue: number | null; items: Item[] };

const or = <T>(a: T | null | undefined, b: T): T => (a == null ? b : a);

export function parseMoney(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const n = parseFloat(String(v).replace(/[^0-9.]/g, ''));
  return isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s && !/\{\$/.test(s) ? s : null;
}

function param(name: string): string | null {
  try {
    return new URLSearchParams(location.search).get(name);
  } catch {
    return null;
  }
}

function productNoFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const u = new URL(href, location.href);
    const q = u.searchParams.get('product_no');
    if (q) return q;
    const m = u.pathname.match(/\/product\/[^/]+\/(\d+)(?:\/|$)/) || u.pathname.match(/^\/surl\/p\/(\d+)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

// ---------- page kind ----------

export type Kind = 'category' | 'product' | 'checkout' | 'order_complete' | '';

/** Subset of classifyPageType the tracker needs (kept tiny; the server re-derives page_type). */
export function pageKind(path: string): Kind {
  const p = path.toLowerCase().replace(/^\/shop\d+(?=\/|$)/, '') || '/';
  if (/^\/order\/order_result\.html$/.test(p)) return 'order_complete';
  if (/^\/order\/orderform\.html$/.test(p)) return 'checkout';
  if (/^\/product\/list[a-z_]*\.html$|^\/category(\/|$)/.test(p)) return 'category';
  if (/^\/product\/detail\.html$|^\/surl\/p\/\d|^\/product\/[^/]+\/\d+(\/|$)/.test(p)) return 'product';
  return '';
}

// ---------- category / product ----------

export function getCateNo(): string | null {
  const q = param('cate_no');
  if (q) return q;
  const m = location.pathname.match(/^(?:\/shop\d+)?\/category\/[^/]+\/(\d+)(?:\/|$)/);
  return m ? m[1] : null;
}

function meta(prop: string): string | null {
  try {
    const el = document.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`);
    return el ? el.getAttribute('content') : null;
  } catch {
    return null;
  }
}

export function readProduct(): { product_no: string | null; product_name: string | null; price: number | null; cate_no?: string } | null {
  const w = W();
  const no = str(w.iProductNo) || str(param('product_no')) || productNoFromHref(location.href);
  let name = str(w.product_name);
  if (!name) {
    const og = meta('og:title');
    if (og) name = og.replace(new RegExp(`\\s*-\\s*\\[?${BRAND_NAME}\\]?\\s*$`), '').trim() || null;
  }
  const price = or(parseMoney(w.product_price), parseMoney(meta('product:price:amount')));
  if (!no && !name) return null;
  const out: { product_no: string | null; product_name: string | null; price: number | null; cate_no?: string } = {
    product_no: no,
    product_name: name,
    price,
  };
  const cate = param('cate_no');
  if (cate) out.cate_no = cate;
  return out;
}

// ---------- add to cart / naver pay ----------

export function isBasketUrl(url: string | null | undefined): boolean {
  return !!url && url.indexOf('/exec/front/order/basket/') !== -1;
}

/** Best-effort parse of the basket request body (only product_no / quantity are looked at). */
export function parseBasketBody(body: unknown): { product_no?: string; quantity?: number } {
  const out: { product_no?: string; quantity?: number } = {};
  try {
    const text = typeof body === 'string' || body instanceof URLSearchParams ? String(body) : '';
    const g = (k: string) =>
      (text.match(new RegExp('(?:^|[&"?])' + k + '(?:%5B%5D|\\[\\d*\\])?(?:=|":\\s*"?)(\\d+)')) || [])[1];
    const p = g('product_no');
    const q = g('quantity');
    if (p) out.product_no = p;
    if (q) out.quantity = parseInt(q, 10);
  } catch {
    /* ignore */
  }
  return out;
}

/**
 * Cafe24 posts several commands to the basket endpoint (add, delete, modify, ...). If the body is readable
 * and has a `command` param, only `add` counts; without a command param we keep counting (best effort).
 */
export function isAddCommand(body: unknown): boolean {
  try {
    const text = typeof body === 'string' || body instanceof URLSearchParams ? String(body) : '';
    const m = text.match(/(?:^|[&"?])command(?:=|"\s*:\s*")([^&"]*)/);
    if (!m) return true;
    return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim().toLowerCase() === 'add';
  } catch {
    return true;
  }
}

export function buildCartProps(body: unknown): AnyObj {
  const ctx = readProduct();
  const b = parseBasketBody(body);
  const same = !!ctx && (!b.product_no || b.product_no === ctx.product_no);
  const props: AnyObj = {
    product_no: or(b.product_no, ctx ? ctx.product_no : null),
    product_name: same && ctx ? ctx.product_name : null,
    price: same && ctx ? ctx.price : null,
  };
  if (b.quantity) props.quantity = b.quantity;
  return props;
}

let hooked = false;

/** Wraps XHR and fetch to detect Cafe24 basket requests. Original behavior is preserved exactly. */
export function watchCart(onCart: (props: AnyObj) => void): void {
  if (hooked) return;
  hooked = true;
  let last = 0;
  const fire = (body: unknown) => {
    try {
      if (!isAddCommand(body)) return;
      const now = Date.now();
      if (now - last < 1000) return;
      last = now;
      onCart(buildCartProps(body));
    } catch {
      /* ignore */
    }
  };
  try {
    const XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
    if (XHR) {
      const open = XHR.open;
      const send = XHR.send;
      XHR.open = function (this: XMLHttpRequest, ...args: unknown[]) {
        try {
          (this as unknown as AnyObj).__cdnUrl = String(args[1]);
        } catch {
          /* ignore */
        }
        return (open as (...a: unknown[]) => unknown).apply(this, args);
      } as typeof XHR.open;
      XHR.send = function (this: XMLHttpRequest, ...args: unknown[]) {
        try {
          if (isBasketUrl((this as unknown as AnyObj).__cdnUrl as string)) fire(args[0]);
        } catch {
          /* ignore */
        }
        return (send as (...a: unknown[]) => unknown).apply(this, args);
      } as typeof XHR.send;
    }
  } catch {
    /* ignore */
  }
  try {
    const orig = window.fetch;
    if (typeof orig === 'function') {
      window.fetch = function (this: unknown, ...args: unknown[]) {
        try {
          const input = args[0] as unknown;
          let url = '';
          if (typeof input === 'string') url = input;
          else if (input && typeof (input as { url?: unknown }).url === 'string') url = (input as { url: string }).url;
          else if (input) url = String(input);
          if (isBasketUrl(url)) fire(args[1] && (args[1] as { body?: unknown }).body);
        } catch {
          /* ignore */
        }
        return (orig as (...a: unknown[]) => Promise<Response>).apply(this, args);
      } as typeof window.fetch;
    }
  } catch {
    /* ignore */
  }
}

function isNaverPayEl(el: Element): boolean {
  const key = ((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
  return key.indexOf('naverchk') !== -1 || (key.indexOf('naver') !== -1 && key.indexOf('pay') !== -1);
}

export function watchNaverPay(onClick: (props: AnyObj) => void): void {
  let last = 0;
  document.addEventListener(
    'click',
    (e) => {
      try {
        let el = e.target as Element | null;
        for (let i = 0; el && i < 8; i++, el = el.parentElement) {
          if (isNaverPayEl(el)) {
            const now = Date.now();
            if (now - last < 1000) return;
            last = now;
            const p: AnyObj = { method: 'naverpay' };
            const prod = readProduct();
            if (prod && prod.product_no) p.product_no = prod.product_no;
            onClick(p);
            return;
          }
        }
      } catch {
        /* ignore */
      }
    },
    true,
  );
}

// ---------- purchase ----------

function txt(el: Element | null | undefined): string {
  return el && el.textContent ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

function itemFrom(o: AnyObj): Item {
  return {
    product_no: str(o.product_no),
    product_name: str(o.product_name),
    price: or(parseMoney(o.product_price), parseMoney(o.price)),
    quantity: or(parseMoney(o.quantity) || parseMoney(o.product_quantity), 1),
  };
}

/** Shared by CDN_ORDER and the Cafe24 external-script variable (same shape, different key names). */
function fromObj(o: AnyObj | undefined, revKeys: string[], itemsKey: string): Partial<Order> | null {
  if (!o || typeof o !== 'object') return null;
  const out: Partial<Order> = {};
  const id = str(o.order_id);
  if (id) out.order_id = id;
  for (const k of revKeys) {
    const rev = parseMoney(o[k]);
    if (rev != null) {
      out.revenue = rev;
      break;
    }
  }
  const list = o[itemsKey];
  if (Array.isArray(list)) out.items = (list as AnyObj[]).map(itemFrom);
  return out;
}

function fromEcVariable(): Partial<Order> | null {
  const w = W();
  let d = w.EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA as AnyObj | undefined;
  try {
    const c = w.CAFE24 as { getDeprecatedNamespace?: (n: string) => unknown } | undefined;
    if (!d && c && c.getDeprecatedNamespace) d = c.getDeprecatedNamespace('EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA') as AnyObj;
  } catch {
    /* ignore */
  }
  return fromObj(d, ['payed_amount', 'total_price', 'order_price'], 'order_product');
}

function fromDom(): Partial<Order> | null {
  const out: Partial<Order> = {};
  const idText = txt(document.querySelector('.resultArea .resultInfo .orderNumber'));
  const m = idText.replace(/^[^:：]*[:：]/, '').match(/\d{4,}(?:-\d+)*/);
  if (m) out.order_id = m[0];

  const totalEl = document.querySelector('.resultArea .resultInfo .totalPrice .txtEm');
  if (totalEl) {
    const c = totalEl.cloneNode(true) as Element;
    c.querySelectorAll('.refer').forEach((n) => n.parentNode && n.parentNode.removeChild(n));
    const t = txt(c).replace(/^[^:：]*[:：]/, '');
    const rev = parseMoney(t);
    if (rev != null) out.revenue = rev;
  }

  const els: Element[] = [];
  // Order_normalresultlist / Order_individualresultlist / Order_oversearesultlist
  document.querySelectorAll('[module^="Order_"][module$="resultlist"] .ec-base-prdInfo').forEach((e) => els.push(e));
  if (!els.length) document.querySelectorAll('.orderArea .ec-base-prdInfo').forEach((e) => els.push(e));
  const items: Item[] = [];
  for (const el of els) {
    const a = el.querySelector('.thumbnail a') as HTMLAnchorElement | null;
    const name = txt(el.querySelector('.prdName'));
    const wrap = el.querySelector('.description .optionWrap');
    let qty = 1;
    if (wrap) {
      const kids = Array.prototype.filter.call(wrap.children, (c: Element) => c.classList.contains('optionItem')) as Element[];
      const q = kids.length ? txt(kids[kids.length - 1]).match(/(\d+)\s*개/) : null;
      if (q) qty = parseInt(q[1], 10);
    }
    const line = parseMoney(txt(el.querySelector('.proPrice')).replace(/\(.*$/, '').replace(/[^0-9]/g, ''));
    items.push({
      product_no: productNoFromHref(a ? a.getAttribute('href') : null),
      product_name: name && !/\{\$/.test(name) ? name : null,
      price: line != null ? Math.round(line / Math.max(qty, 1)) : null,
      quantity: qty,
    });
  }
  if (items.length) out.items = items;
  return out.order_id || out.revenue != null || out.items ? out : null;
}

/** Order sources, merged: CDN_ORDER wins for order_id / revenue; then EC variable, URL param, DOM. */
export function readOrder(): Order | null {
  const sources = [fromObj(W().CDN_ORDER as AnyObj, ['revenue'], 'items'), fromEcVariable(), { order_id: str(param('order_id')) || undefined } as Partial<Order>, fromDom()];
  const pick = <K extends keyof Order>(k: K): Order[K] | undefined => {
    for (const s of sources) if (s && s[k] !== undefined && s[k] !== null) return s[k] as Order[K];
    return undefined;
  };
  const order_id = pick('order_id');
  if (!order_id) return null;
  let items: Item[] | undefined;
  for (const s of sources) if (s && s.items && s.items.length) { items = s.items; break; }
  return { order_id, revenue: or(pick('revenue'), null), items: items || [] };
}

/** Returns true if the order was already recorded; otherwise records it (keeps the last 50). */
export function markOrderOnce(id: string): boolean {
  try {
    let arr: unknown = JSON.parse(lsGet('cdn_orders') || '[]');
    if (!Array.isArray(arr)) arr = [];
    if ((arr as string[]).indexOf(id) >= 0) return true;
    (arr as string[]).push(id);
    lsSet('cdn_orders', JSON.stringify((arr as string[]).slice(-50)));
  } catch {
    /* ignore */
  }
  return false;
}
