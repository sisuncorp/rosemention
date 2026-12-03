import { createHash } from 'node:crypto';
import type { NewEvent } from '@/db/schema';
import { classifyChannel, type Attribution } from '@/lib/rules/channel';
import { classifyPageType } from '@/lib/rules/pageType';
import { extractCampaignParams } from '@/lib/rules/params';
import { detectInapp, parseUa } from '@/lib/rules/ua';
import { EventSchema, MAX_EVENTS, type Envelope, type Touch } from './schema';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function kstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

/** sha256(ip + YYYY-MM-DD(KST) + secret) hex: deterministic within a KST day. */
export function hashIp(ip: string, secret: string, now: Date): string {
  return createHash('sha256').update(ip + kstDate(now) + secret).digest('hex');
}

export function clientIp(h: Headers): string {
  const xff = h.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return h.get('x-real-ip')?.trim() || 'unknown';
}

export type LinkInfo = { channel: string };

export type TouchInfo = {
  attr: Attribution;
  clickIds: Record<string, string> | null;
  linkClickId: string | null;
  referrerHost: string | null;
  inapp: string | null;
};

export type NormalizeCtx = {
  ua: string;
  ipHash: string;
  country: string | null;
  region: string | null;
  now: Date;
  /** link_click id (lid) -> link info, resolved by the caller from the DB. */
  links: Map<string, LinkInfo>;
};

export type NormalizedEvent = {
  row: NewEvent;
  /** event carries its own non-direct, non-ignored attribution (a new touch) */
  isTouch: boolean;
  info: TouchInfo;
};

export type NormalizedBatch = {
  visitorId: string;
  sessionId: string;
  events: NormalizedEvent[];
  dropped: number;
  /** latest touch in this batch, if any */
  touch: TouchInfo | null;
  /** attribution of the first event (used when the session row is created without a touch) */
  fallback: TouchInfo | null;
  /** first-touch attribution for the visitor row */
  visitorFirst: TouchInfo | null;
  visitCount: number;
  isNewVisitor: boolean;
  startedAt: Date | null;
  lastSeenAt: Date | null;
  landingPath: string | null;
  pageviews: number;
};

export function collectLids(env: Envelope, rawEvents: unknown[]): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && UUID_RE.test(v)) out.add(v.toLowerCase());
  };
  add(env.ft?.lid);
  add(env.lt?.lid);
  for (const e of rawEvents.slice(0, MAX_EVENTS)) {
    const url = (e as { url?: unknown } | null)?.url;
    if (typeof url === 'string') add(extractCampaignParams(url).lid);
  }
  return [...out];
}

function hostOf(ref: string | null | undefined): string | null {
  if (!ref) return null;
  try {
    return new URL(ref).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function pathOf(url: string): string | null {
  try {
    const u = new URL(url, 'https://placeholder.invalid');
    return u.pathname + u.search;
  } catch {
    return null;
  }
}

function stripHash(url: string): string {
  const i = url.indexOf('#');
  return i >= 0 ? url.slice(0, i) : url;
}

type TouchIn = {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  clickIds?: Record<string, string> | null;
  lid?: string | null;
  ref?: string | null;
};

function describe(input: TouchIn, inapp: string | null, links: Map<string, LinkInfo>): TouchInfo {
  const lid = input.lid && UUID_RE.test(input.lid) ? input.lid.toLowerCase() : null;
  const link = lid ? links.get(lid) : undefined;
  const attr = classifyChannel({
    linkChannel: link?.channel ?? null,
    utmSource: input.utmSource,
    utmMedium: input.utmMedium,
    utmCampaign: input.utmCampaign,
    clickIds: input.clickIds,
    referrer: input.ref,
    inapp,
  });
  const ids = input.clickIds && Object.keys(input.clickIds).length ? input.clickIds : null;
  return {
    attr,
    clickIds: ids,
    linkClickId: link ? lid : null,
    referrerHost: hostOf(input.ref),
    inapp,
  };
}

function touchIn(t: Touch | null | undefined): TouchIn {
  return {
    utmSource: t?.utm?.source,
    utmMedium: t?.utm?.medium,
    utmCampaign: t?.utm?.campaign,
    clickIds: t?.clickIds ?? null,
    lid: t?.lid,
    ref: t?.ref,
  };
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^0-9.\-]/g, ''));
    if (v.trim() && Number.isFinite(n)) return n;
  }
  return null;
}

/** Returns sanitized props, or null to signal the event must be dropped. */
function cleanProps(type: string, props: Record<string, unknown> | null | undefined) {
  let p: Record<string, unknown> | null = props ? { ...props } : null;
  if (type !== 'purchase') {
    if (p && JSON.stringify(p).length > MAX_PROPS_CHARS) p = null;
    return p;
  }
  const rawId = p?.order_id;
  if ((typeof rawId !== 'string' && typeof rawId !== 'number') || String(rawId).trim() === '') return null;
  const items = Array.isArray(p?.items)
    ? (p!.items as unknown[]).slice(0, 50).flatMap((it) => {
        if (!it || typeof it !== 'object') return [];
        const o = it as Record<string, unknown>;
        return [
          {
            product_no: o.product_no == null ? null : String(o.product_no),
            product_name: typeof o.product_name === 'string' ? o.product_name.slice(0, 300) : null,
            price: num(o.price),
            quantity: num(o.quantity) ?? 1,
          },
        ];
      })
    : [];
  p = { ...p, order_id: String(rawId).trim().slice(0, 100), revenue: num(p?.revenue) == null ? null : Math.max(0, num(p?.revenue) as number), items };
  return fitPurchaseProps(p);
}

const MAX_PROPS_CHARS = 2048;

/**
 * A purchase must never be dropped for size (it carries revenue): keep order_id/revenue and shrink `items`
 * (extra keys first, then long names, then items from the end) until the serialized props fit.
 */
function fitPurchaseProps(p: Record<string, unknown>): Record<string, unknown> {
  const fits = (x: unknown) => JSON.stringify(x).length <= MAX_PROPS_CHARS;
  if (fits(p)) return p;
  type Item = { product_name: string | null } & Record<string, unknown>;
  const slim = { order_id: p.order_id, revenue: p.revenue, items: p.items as Item[] };
  if (fits(slim)) return slim;
  slim.items = slim.items.map((it) => ({ ...it, product_name: it.product_name ? it.product_name.slice(0, 60) : null }));
  while (slim.items.length > 0 && !fits(slim)) slim.items = slim.items.slice(0, -1);
  return slim;
}

export function normalizeBatch(env: Envelope, rawEvents: unknown[], ctx: NormalizeCtx): NormalizedBatch {
  const ua = ctx.ua;
  const parsedUa = parseUa(ua);
  const inapp = detectInapp(ua);
  const nowMs = ctx.now.getTime();

  const ltInfo = describe(touchIn(env.lt), inapp, ctx.links);
  const events: NormalizedEvent[] = [];
  let dropped = 0;

  for (const raw of rawEvents.slice(0, MAX_EVENTS)) {
    const parsed = EventSchema.safeParse(raw);
    if (!parsed.success) {
      dropped++;
      continue;
    }
    const ev = parsed.data;
    const url = stripHash(ev.url);
    const path = pathOf(url);
    if (path === null) {
      dropped++;
      continue;
    }
    const props = cleanProps(ev.t, ev.props);
    if (ev.t === 'purchase' && props === null) {
      dropped++;
      continue;
    }

    const own = extractCampaignParams(url);
    const ownIn: TouchIn = {
      utmSource: own.utm.source,
      utmMedium: own.utm.medium,
      utmCampaign: own.utm.campaign,
      clickIds: Object.keys(own.clickIds).length ? own.clickIds : null,
      lid: own.lid,
      ref: ev.ref,
    };
    // Would this event be a new attribution on its own (ignoring the UA's in-app hint)?
    const ownInfo = ev.t === 'page_leave' ? null : describe(ownIn, null, ctx.links);
    const isTouch = !!ownInfo && !ownInfo.attr.isDirect;
    const info = isTouch ? describe(ownIn, inapp, ctx.links) : ltInfo;

    const occ = Number.isFinite(ev.ts) && ev.ts > nowMs - 2 * 86400_000 && ev.ts < nowMs + 10 * 60_000 ? ev.ts : nowMs;
    const prevPath = ev.prev ? pathOf(ev.prev) : null;

    const row: NewEvent = {
      occurredAt: new Date(occ),
      eventType: ev.t,
      visitorId: env.vid,
      sessionId: env.sid,
      isNewVisitor: env.isNewVisitor,
      visitCount: env.visitCount,
      url,
      path,
      title: ev.title ? ev.title.slice(0, 500) : null,
      pageType: classifyPageType(path),
      prevPath,
      engagedMs: ev.t === 'page_leave' && ev.engagedMs != null ? Math.min(Math.round(ev.engagedMs), 86400_000) : null,
      referrer: ev.ref ?? null,
      referrerHost: hostOf(ev.ref),
      utmSource: own.utm.source,
      utmMedium: own.utm.medium,
      utmCampaign: own.utm.campaign,
      utmTerm: own.utm.term,
      utmContent: own.utm.content,
      clickIds: ownIn.clickIds ?? null,
      inapp,
      linkClickId: info.linkClickId,
      channel: info.attr.channel,
      deviceType: parsedUa.deviceType,
      os: parsedUa.os,
      osVersion: parsedUa.osVersion,
      browser: parsedUa.browser,
      browserVersion: parsedUa.browserVersion,
      userAgent: ua.slice(0, 512),
      country: ctx.country,
      region: ctx.region,
      ipHash: ctx.ipHash,
      props: props ?? null,
    };
    events.push({ row, isTouch, info });
  }

  events.sort((a, b) => a.row.occurredAt!.getTime() - b.row.occurredAt!.getTime());
  const touches = events.filter((e) => e.isTouch);
  const touch = touches.length ? touches[touches.length - 1].info : null;
  const fallback = events[0]?.info ?? null;
  const visitorFirst = env.ft ? describe(touchIn(env.ft), inapp, ctx.links) : (touch ?? fallback);

  return {
    visitorId: env.vid,
    sessionId: env.sid,
    events,
    dropped,
    touch,
    fallback,
    visitorFirst,
    visitCount: env.visitCount,
    isNewVisitor: env.isNewVisitor,
    startedAt: events[0]?.row.occurredAt ?? null,
    lastSeenAt: events.length ? events[events.length - 1].row.occurredAt! : null,
    landingPath: events[0]?.row.path ?? null,
    pageviews: events.filter((e) => e.row.eventType === 'page_view').length,
  };
}
