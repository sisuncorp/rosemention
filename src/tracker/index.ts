import { buildArrival, isNewCampaignArrival, isOwnHost, refHost, stripHash, updateAttribution } from './attribution';
import { getCateNo, pageKind, markOrderOnce, readOrder, readProduct, watchCart, watchNaverPay } from './cafe24';
import { initDebug } from './debug';
import { startEngagement } from './engagement';
import { getVisitorId, touchSession } from './ids';
import { createQueue, type Envelope, type TrackEvent } from './queue';

export function resolveEndpoint(): string | null {
  try {
    const cs = document.currentScript as HTMLScriptElement | null;
    let src = cs && cs.src ? cs.src : '';
    if (!src) {
      const el = document.querySelector('script[src*="/t.js"]') as HTMLScriptElement | null;
      src = el ? el.src : '';
    }
    if (!src) return null;
    return new URL(src, location.href).origin + '/api/collect';
  } catch {
    return null;
  }
}

function prevPath(cur: string): string | undefined {
  try {
    const p = sessionStorage.getItem('cdn_prev');
    sessionStorage.setItem('cdn_prev', cur);
    return p || undefined;
  } catch {
    return undefined;
  }
}

export function boot(endpointOverride?: string): void {
  try {
    const w = window as unknown as Record<string, unknown>;
    if (w.__cdnTracker) return;
    initDebug(location.href);
    const endpoint = endpointOverride || resolveEndpoint();
    if (!endpoint) return;
    w.__cdnTracker = true;

    const vid = getVisitorId();
    const now = Date.now();
    const href = location.href;
    const arrival = buildArrival(href, document.referrer, now);
    let session = touchSession(now, isNewCampaignArrival(arrival));
    const touches = updateAttribution(arrival);

    const queue = createQueue(endpoint, (): Envelope => ({
      v: 1,
      vid,
      sid: session.sid,
      isNewVisitor: session.visitCount === 1,
      visitCount: session.visitCount,
      sessionStart: session.sessionStart,
      ft: touches.ft,
      lt: touches.lt,
    }));

    const track = (t: TrackEvent['t'], extra: Partial<TrackEvent> = {}) => {
      try {
        const ts = Date.now();
        const next = touchSession(ts, false);
        if (next.sid !== session.sid) {
          queue.flush();
          session = next;
        }
        queue.push(Object.assign({ t, ts, url: stripHash(location.href) }, extra) as TrackEvent);
      } catch {
        /* ignore */
      }
    };

    const pageType = pageKind(location.pathname);
    const host = document.referrer ? refHost(document.referrer) : '';
    const ref = document.referrer && host && !isOwnHost(host) ? document.referrer.slice(0, 1000) : undefined;

    const start = () => {
      try {
        track('page_view', { title: document.title.slice(0, 300), ref, prev: prevPath(location.pathname) });
        if (pageType === 'category') {
          const cate = getCateNo();
          track('product_list_view', { props: cate ? { cate_no: cate } : {} });
        } else if (pageType === 'product') {
          const p = readProduct();
          if (p) track('product_view', { props: p });
        } else if (pageType === 'checkout') {
          track('begin_checkout', { props: { method: 'cafe24' } });
        } else if (pageType === 'order_complete') {
          trackPurchase(track);
        }
        watchCart((props) => track('add_to_cart', { props }));
        watchNaverPay((props) => track('begin_checkout', { props }));
        startEngagement(
          (engagedMs) => track('page_leave', { engagedMs: Math.round(engagedMs) }),
          () => queue.flush(),
        );
      } catch {
        /* ignore */
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  } catch {
    /* never throw */
  }
}

function trackPurchase(track: (t: TrackEvent['t'], e?: Partial<TrackEvent>) => void): void {
  let tries = 0;
  const attempt = () => {
    try {
      const order = readOrder();
      // Wait (up to 10 x 300ms) until the order id AND its revenue are known; after that, an order with
      // an unknown revenue is still sent, with revenue null.
      if (!order || (order.revenue == null && tries < 10)) {
        if (tries++ < 10) setTimeout(attempt, 300);
        return;
      }
      if (markOrderOnce(order.order_id)) return;
      track('purchase', { props: { order_id: order.order_id, revenue: order.revenue, items: order.items } });
    } catch {
      /* ignore */
    }
  };
  attempt();
}
