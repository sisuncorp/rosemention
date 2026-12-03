import { isShopHost } from '../lib/brand';
import { isIgnoredReferrer } from '../lib/rules/channel';
import { extractCampaignParams } from '../lib/rules/params';
import { kvGet, kvSet, lsGet, lsSet } from './ids';

export type Touch = {
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
  clickIds: Record<string, string>;
  lid: string | null;
  ref: string | null;
  landing: string;
  ts: number;
};

export type Arrival = {
  touch: Touch;
  /** true when the arrival carries campaign params (utm / click id / _lid) */
  hasCampaign: boolean;
  /** true when it's a non-direct, non-ignored arrival (campaign params or external referrer) */
  nonDirect: boolean;
  sig: string;
};

export function stripHash(url: string): string {
  const i = url.indexOf('#');
  return i >= 0 ? url.slice(0, i) : url;
}

export function refHost(ref: string): string {
  try {
    return new URL(ref).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isOwnHost(host: string): boolean {
  return isShopHost(host);
}

export function buildArrival(href: string, referrer: string, now: number): Arrival {
  const p = extractCampaignParams(href);
  const hasCampaign =
    Object.values(p.utm).some(Boolean) || Object.keys(p.clickIds).length > 0 || !!p.lid;
  const host = referrer ? refHost(referrer) : '';
  const externalRef = !!host && !isIgnoredReferrer(host);
  const landing = stripHash(href).slice(0, 1000);
  return {
    touch: { utm: p.utm, clickIds: p.clickIds, lid: p.lid, ref: referrer ? referrer.slice(0, 500) : null, landing, ts: now },
    hasCampaign,
    nonDirect: hasCampaign || externalRef,
    sig: hasCampaign ? JSON.stringify([p.utm, p.clickIds, p.lid]) : '',
  };
}

/** True if this arrival should open a new session (campaign params that differ from the last seen). */
export function isNewCampaignArrival(a: Arrival): boolean {
  if (!a.hasCampaign) return false;
  return lsGet('cdn_ls') !== a.sig;
}

function parse(raw: string | null): Touch | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw);
    return t && typeof t === 'object' && typeof t.landing === 'string' ? (t as Touch) : null;
  } catch {
    return null;
  }
}

function save(name: string, t: Touch): void {
  const json = JSON.stringify(t);
  // cookie is capped at ~4KB; keep it small, localStorage always gets the value
  kvSet(name, json, encodeURIComponent(json).length < 1500);
}

export function getTouches(): { ft: Touch | null; lt: Touch | null } {
  return { ft: parse(kvGet('cdn_ft')), lt: parse(kvGet('cdn_lt')) };
}

/** First touch is stored once; last touch is replaced only by a non-direct arrival. */
export function updateAttribution(a: Arrival): { ft: Touch; lt: Touch } {
  let { ft, lt } = getTouches();
  if (!ft) {
    ft = a.touch;
    save('cdn_ft', ft);
  }
  if (!lt || a.nonDirect) {
    lt = a.touch;
    save('cdn_lt', lt);
  }
  if (a.hasCampaign) lsSet('cdn_ls', a.sig);
  return { ft, lt };
}
