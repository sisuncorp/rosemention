import bcrypt from 'bcryptjs';
import { ProxyAgent, fetch as undiciFetch } from 'undici';

export const NAVER_API_BASE = 'https://api.commerce.naver.com/external';

export type NaverCredentials = { clientId: string; clientSecret: string; proxyUrl?: string };

type FetchLike = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

/** Credentials from env, or null when the integration is not configured. */
export function naverCredentials(): NaverCredentials | null {
  const clientId = process.env.NAVER_ID;
  const clientSecret = process.env.NAVER_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, proxyUrl: process.env.NAVER_PROXY_URL || undefined };
}

/** client_secret_sign = base64(bcrypt(`${clientId}_${timestamp}`, clientSecret)); the secret is a bcrypt salt. */
export function signSecret(clientId: string, clientSecret: string, timestamp: number): string {
  return Buffer.from(bcrypt.hashSync(`${clientId}_${timestamp}`, clientSecret)).toString('base64');
}

export class NaverApiError extends Error {
  constructor(
    public status: number,
    public code: string | undefined,
    public traceId: string | undefined,
    message: string | undefined,
  ) {
    // Only status / code / traceId / Naver's message: never response payloads (they can hold personal data).
    super(`naver ${status}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}${traceId ? ` (trace ${traceId})` : ''}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function defaultFetch(proxyUrl?: string): FetchLike {
  const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;
  return (url, init) => undiciFetch(url, { ...init, dispatcher });
}

export type NaverClient = {
  get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
};

/** Commerce API client: token per client instance, 401 → re-issue once, 429/5xx → retry twice. */
export function createNaverClient(
  creds: NaverCredentials,
  opts: { fetch?: FetchLike; now?: () => number; retryDelayMs?: number } = {},
): NaverClient {
  const doFetch = opts.fetch ?? defaultFetch(creds.proxyUrl);
  const now = opts.now ?? Date.now;
  const retryDelayMs = opts.retryDelayMs ?? 500;
  let token: string | null = null;

  async function issueToken(): Promise<string> {
    const timestamp = now();
    const res = await doFetch(`${NAVER_API_BASE}/v1/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: creds.clientId,
        timestamp: String(timestamp),
        client_secret_sign: signSecret(creds.clientId, creds.clientSecret, timestamp),
        grant_type: 'client_credentials',
        type: 'SELF',
      }).toString(),
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status !== 200 || typeof body?.access_token !== 'string') throw toError(res.status, body);
    return body.access_token;
  }

  async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let reissued = false;
    for (let attempt = 0; ; attempt++) {
      token ??= await issueToken();
      const res = await doFetch(`${NAVER_API_BASE}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.status >= 200 && res.status < 300) return json as T;
      if (res.status === 401 && !reissued) {
        reissued = true;
        token = null;
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
      throw toError(res.status, json);
    }
  }

  return {
    get(path, params = {}) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
      const q = qs.toString();
      return request('GET', q ? `${path}?${q}` : path);
    },
    post(path, body) {
      return request('POST', path, body);
    },
  };
}

function toError(status: number, body: Record<string, unknown> | null): NaverApiError {
  const s = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return new NaverApiError(status, s(body?.code), s(body?.traceId), s(body?.message));
}
