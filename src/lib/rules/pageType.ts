export type PageType =
  | 'main'
  | 'category'
  | 'product'
  | 'cart'
  | 'checkout'
  | 'order_complete'
  | 'join'
  | 'login'
  | 'board'
  | 'other';

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Classify a URL path (query/hash tolerated) into a page type. Spec §6. */
export function classifyPageType(path: string): PageType {
  let p = (path ?? '').trim();
  // tolerate full URLs
  const m = p.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]+(.*)$/i);
  if (m) p = m[1] || '/';
  p = p.split('#')[0].split('?')[0];
  p = safeDecode(p).toLowerCase();
  if (!p.startsWith('/')) p = '/' + p;
  // Cafe24 multi-shop prefix, e.g. /shop1/order/basket.html (seen on the mobile skin)
  p = p.replace(/^\/shop\d+(?=\/|$)/, '') || '/';

  if (p === '/' || p === '/index.html' || p === '/index.php') return 'main';

  if (/^\/order\/basket\.html$/.test(p)) return 'cart';
  if (/^\/order\/orderform\.html$/.test(p)) return 'checkout';
  if (/^\/order\/order_result\.html$/.test(p)) return 'order_complete';

  if (/^\/member\/join/.test(p)) return 'join';
  if (/^\/member\/login/.test(p)) return 'login';
  if (/^\/board(\/|$)/.test(p)) return 'board';

  if (/^\/product\/list[a-z_]*\.html$/.test(p)) return 'category'; // list.html, list_thumb.html, ...
  if (/^\/category(\/|$)/.test(p)) return 'category';

  if (/^\/product\/detail\.html$/.test(p)) return 'product';
  if (/^\/surl\/p\/\d+/.test(p)) return 'product';
  // /product/{name}/{no}/...
  if (/^\/product\/[^/]+\/\d+(\/|$)/.test(p)) return 'product';

  return 'other';
}
