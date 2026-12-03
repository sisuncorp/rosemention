import { dlog } from './debug';
import type { Touch } from './attribution';

export type TrackEvent = {
  t: 'page_view' | 'page_leave' | 'product_list_view' | 'product_view' | 'add_to_cart' | 'begin_checkout' | 'purchase';
  ts: number;
  url: string;
  title?: string;
  ref?: string;
  prev?: string;
  engagedMs?: number;
  props?: Record<string, unknown>;
};

export type Envelope = {
  v: 1;
  vid: string;
  sid: string;
  isNewVisitor: boolean;
  visitCount: number;
  sessionStart: boolean;
  ft: Touch | null;
  lt: Touch | null;
};

export const FLUSH_COUNT = 10;
export const FLUSH_MS = 2000;
/** sendBeacon allows ~64KB; stay well under it. */
export const MAX_BATCH_BYTES = 48 * 1024;
const MAX_BATCH_EVENTS = 30;

function byteLen(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

export function createQueue(endpoint: string, envelope: () => Envelope) {
  let buf: TrackEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sidSent: string | null = null;

  function send(body: string): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        if (navigator.sendBeacon(endpoint, new Blob([body], { type: 'text/plain' }))) return;
      }
    } catch {
      /* fall through */
    }
    try {
      fetch(endpoint, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(
        () => undefined,
      );
    } catch {
      /* ignore */
    }
  }

  function flush(): void {
    try {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!buf.length) return;
      const env = envelope();
      // cap each batch by event count and serialized size (always at least one event)
      let size = byteLen(JSON.stringify(env)) + 16;
      let n = 0;
      while (n < buf.length && n < MAX_BATCH_EVENTS) {
        const s = byteLen(JSON.stringify(buf[n])) + 1;
        if (n > 0 && size + s > MAX_BATCH_BYTES) break;
        size += s;
        n++;
      }
      const events = buf.slice(0, n);
      buf = buf.slice(n);
      // sessionStart only on the first batch for a given session id
      const start = env.sessionStart && sidSent !== env.sid;
      sidSent = env.sid;
      const payload = Object.assign({}, env, { sessionStart: start, events });
      dlog('send', payload);
      send(JSON.stringify(payload));
      if (buf.length) flush();
    } catch {
      /* ignore */
    }
  }

  function push(ev: TrackEvent): void {
    try {
      buf.push(ev);
      if (buf.length >= FLUSH_COUNT) flush();
      else if (!timer) timer = setTimeout(flush, FLUSH_MS);
    } catch {
      /* ignore */
    }
  }

  return { push, flush };
}
