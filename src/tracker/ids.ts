import { isShopHost, SHOP_DOMAIN } from '../lib/brand';
/** Visitor / session identifiers and the cookie + localStorage key-value layer. */
export const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const TWO_YEARS_S = 2 * 365 * 86400;


export function readCookie(name: string): string | null {
  try {
    const parts = document.cookie ? document.cookie.split('; ') : [];
    for (const p of parts) {
      const i = p.indexOf('=');
      if (p.slice(0, i) === name) return decodeURIComponent(p.slice(i + 1));
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function writeCookie(name: string, value: string, maxAgeS = TWO_YEARS_S): void {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeS}; SameSite=Lax${isShopHost(location.hostname) ? `; domain=.${SHOP_DOMAIN}` : ''}${secure}`;
  } catch {
    /* ignore */
  }
}

export function lsGet(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

export function lsSet(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    /* ignore */
  }
}

/** Reads cookie, falls back to localStorage (and restores the cookie). */
export function kvGet(name: string): string | null {
  const c = readCookie(name);
  if (c) {
    if (lsGet(name) !== c) lsSet(name, c);
    return c;
  }
  const l = lsGet(name);
  if (l) writeCookie(name, l);
  return l;
}

/** Writes to both cookie and localStorage. Large values go to localStorage only. */
export function kvSet(name: string, value: string, cookie = true): void {
  lsSet(name, value);
  if (cookie) writeCookie(name, value);
}

export function uuid(): string {
  try {
    const c = self.crypto;
    if (c && c.randomUUID) return c.randomUUID();
  } catch {
    /* ignore */
  }
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export function getVisitorId(): string {
  const existing = kvGet('cdn_vid');
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  const id = uuid();
  kvSet('cdn_vid', id);
  return id;
}

export type SessionState = {
  sid: string;
  sessionStart: boolean;
  visitCount: number;
};

function readVisitCount(): number {
  const n = parseInt(kvGet('cdn_vc') || '', 10);
  return n > 0 ? n : 0;
}

/**
 * Resolves the current session. A new session starts after 30 min of inactivity, or when
 * `forceNew` is set (a non-direct campaign arrival). Also bumps the activity timestamp.
 */
export function touchSession(now: number, forceNew = false): SessionState {
  const raw = kvGet('cdn_sid');
  let sid: string | null = null;
  if (raw) {
    const dot = raw.lastIndexOf('.');
    const id = dot > 0 ? raw.slice(0, dot) : '';
    const last = dot > 0 ? parseInt(raw.slice(dot + 1), 36) : 0;
    if (id && last && now - last < SESSION_TIMEOUT_MS && now >= last - 60_000 && !forceNew) sid = id;
  }
  let sessionStart = false;
  let vc = readVisitCount() || 1;
  if (!sid) {
    sid = uuid();
    sessionStart = true;
    if (readVisitCount()) vc++;
    kvSet('cdn_vc', String(vc));
  }
  kvSet('cdn_sid', `${sid}.${now.toString(36)}`);
  return { sid, sessionStart, visitCount: vc };
}
