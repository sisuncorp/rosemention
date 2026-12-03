import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { cafe24Tokens, type Cafe24Token } from '@/db/schema';
import { env } from '@/lib/config';

export const CAFE24_API_VERSION = '2026-03-01';
export const CAFE24_SCOPE = 'mall.read_order';
export const CAFE24_STATE_COOKIE = 'cdn_cafe24_state';

export type Cafe24Config = { clientId: string; clientSecret: string; mallId: string; redirectUri: string };

type FetchLike = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

/** Config from env, or null when the integration is not configured. */
export function cafe24Config(): Cafe24Config | null {
  const clientId = process.env.CAFE24_CLIENT;
  const clientSecret = process.env.CAFE24_SECRET;
  const mallId = process.env.CAFE24_MALL_ID?.trim();
  if (!clientId || !clientSecret || !mallId) return null;
  return { clientId, clientSecret, mallId, redirectUri: `${env().appOrigin}/api/cafe24/callback` };
}

const apiBase = (mallId: string) => `https://${mallId}.cafe24api.com/api/v2`;

export function authorizeUrl(cfg: Cafe24Config, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    state,
    redirect_uri: cfg.redirectUri,
    scope: CAFE24_SCOPE,
  });
  return `${apiBase(cfg.mallId)}/oauth/authorize?${q}`;
}

export class Cafe24ApiError extends Error {
  constructor(public status: number, code: string | undefined, message: string | undefined) {
    super(`cafe24 ${status}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`);
  }
}

function toError(status: number, body: unknown): Cafe24ApiError {
  const b = (body ?? {}) as Record<string, unknown>;
  const err = (b.error ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' ? v : undefined);
  // OAuth errors: {error, error_description}; API errors: {error: {code, message}}.
  return new Cafe24ApiError(status, s(err.code) ?? s(b.error), s(err.message) ?? s(b.error_description));
}

/** Cafe24 token timestamps are KST without an offset ("2026-10-14T11:00:00.000"). */
export function parseKstTimestamp(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}+09:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function tokenRequest(cfg: Cafe24Config, body: Record<string, string>, doFetch: FetchLike) {
  const res = await doFetch(`${apiBase(cfg.mallId)}/oauth/token`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.status !== 200 || typeof json?.refresh_token !== 'string' || typeof json?.access_token !== 'string') {
    throw toError(res.status, json);
  }
  return {
    accessToken: json.access_token,
    accessExpiresAt: parseKstTimestamp(json.expires_at),
    refreshToken: json.refresh_token,
    refreshExpiresAt: parseKstTimestamp(json.refresh_token_expires_at),
    scopes: Array.isArray(json.scopes) ? json.scopes.join(',') : null,
  };
}

async function saveToken(db: Db, mallId: string, t: Awaited<ReturnType<typeof tokenRequest>>): Promise<void> {
  const row = { mallId, ...t, updatedAt: new Date() };
  await db.insert(cafe24Tokens).values(row).onConflictDoUpdate({ target: cafe24Tokens.mallId, set: row });
}

export async function getToken(db: Db, mallId: string): Promise<Cafe24Token | null> {
  const [row] = await db.select().from(cafe24Tokens).where(eq(cafe24Tokens.mallId, mallId));
  return row ?? null;
}

/** OAuth callback: exchange the authorization code and store the tokens. */
export async function exchangeCode(db: Db, cfg: Cafe24Config, code: string, doFetch: FetchLike = fetch): Promise<void> {
  const t = await tokenRequest(cfg, { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri }, doFetch);
  await saveToken(db, cfg.mallId, t);
}

/**
 * Valid access token, refreshing when it expires within 5 minutes. Refreshing rotates the refresh
 * token, so the new one is stored before anything else; callers must hold the cafe24 sync lock.
 */
export async function accessToken(db: Db, cfg: Cafe24Config, doFetch: FetchLike = fetch, now = new Date()): Promise<string> {
  const row = await getToken(db, cfg.mallId);
  if (!row) throw new Error('cafe24 not connected');
  if (row.accessToken && row.accessExpiresAt && row.accessExpiresAt.getTime() - now.getTime() > 5 * 60_000) {
    return row.accessToken;
  }
  const t = await tokenRequest(cfg, { grant_type: 'refresh_token', refresh_token: row.refreshToken }, doFetch);
  await saveToken(db, cfg.mallId, t);
  return t.accessToken;
}

export type Cafe24Client = { get<T>(path: string, params?: Record<string, string | number>): Promise<T> };

export function createCafe24Client(cfg: Cafe24Config, token: string, doFetch: FetchLike = fetch): Cafe24Client {
  return {
    async get(path, params = {}) {
      const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
      for (let attempt = 0; ; attempt++) {
        const res = await doFetch(`${apiBase(cfg.mallId)}${path}${q ? `?${q}` : ''}`, {
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-cafe24-api-version': CAFE24_API_VERSION },
        });
        const json = await res.json().catch(() => null);
        if (res.status >= 200 && res.status < 300) return json as never;
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        throw toError(res.status, json);
      }
    },
  };
}
