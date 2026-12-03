import { createHmac } from 'node:crypto';

export const SEARCHAD_API_BASE = 'https://api.searchad.naver.com';

export type SearchAdCredentials = { apiKey: string; secretKey: string; customerId: string };

type FetchLike = (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text?(): Promise<string>;
}>;

/** Credentials from env, or null when the integration is not configured. */
export function searchAdCredentials(): SearchAdCredentials | null {
  const apiKey = process.env.NAVER_API_KEY;
  const secretKey = process.env.NAVER_SECRET_KEY;
  const customerId = process.env.NAVER_CUSTOMER_ID;
  if (!apiKey || !secretKey || !customerId) return null;
  return { apiKey, secretKey, customerId };
}

/** X-Signature = base64(HMAC-SHA256(secret, `${timestamp}.${method}.${path}`)); path excludes the query. */
export function signRequest(secretKey: string, timestamp: string, method: string, path: string): string {
  return createHmac('sha256', secretKey).update(`${timestamp}.${method}.${path}`).digest('base64');
}

/** `ids` arrays are sent as repeated params (ids=a&ids=b). */
function query(params: Record<string, string | string[]>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const item of Array.isArray(v) ? v : [v]) q.append(k, item);
  return q.toString();
}

export type SearchAdClient = {
  get<T>(path: string, params?: Record<string, string | string[]>): Promise<T>;
  /** Signed POST with a JSON body. */
  post<T>(path: string, body: unknown): Promise<T>;
  /** Signed DELETE; resolves even when the response has no body. */
  delete(path: string): Promise<void>;
  /** Signed GET of a report `downloadUrl` (full URL or path+query); returns the raw text body. */
  download(urlOrPath: string): Promise<string>;
};

/** Signed request; 429 / 5xx → back off (Retry-After or 2s/4s/8s) up to 3 times. */
export function createSearchAdClient(
  creds: SearchAdCredentials,
  opts: { fetch?: FetchLike; retryDelayMs?: number } = {},
): SearchAdClient {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const base = opts.retryDelayMs ?? 2000;

  async function request(method: string, path: string, q: string, body: unknown, raw: boolean): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const timestamp = Date.now().toString();
      const headers: Record<string, string> = {
        'X-Timestamp': timestamp,
        'X-API-KEY': creds.apiKey,
        'X-Customer': creds.customerId,
        'X-Signature': signRequest(creds.secretKey, timestamp, method, path),
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json; charset=UTF-8';
      const res = await doFetch(`${SEARCHAD_API_BASE}${path}${q ? `?${q}` : ''}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      let text: string | null = null;
      let json: unknown = null;
      if (raw && res.text) text = await res.text().catch(() => '');
      else json = await res.json().catch(() => null);
      if (res.status >= 200 && res.status < 300) return raw ? (text ?? '') : json;
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        const retryAfter = Number(res.headers?.get('retry-after') ?? 0);
        await new Promise((r) => setTimeout(r, retryAfter > 0 ? retryAfter * 1000 : base * 2 ** attempt));
        continue;
      }
      const b = (json ?? {}) as Record<string, unknown>;
      const detail = typeof b.title === 'string' ? b.title : typeof b.message === 'string' ? b.message : '';
      throw new Error(`searchad ${res.status}${detail ? `: ${detail}` : ''}`);
    }
  }

  return {
    get: (path, params = {}) => request('GET', path, query(params), undefined, false) as never,
    post: (path, body) => request('POST', path, '', body, false) as never,
    async delete(path) {
      await request('DELETE', path, '', undefined, false);
    },
    async download(urlOrPath) {
      const u = new URL(urlOrPath, SEARCHAD_API_BASE);
      return (await request('GET', u.pathname, u.search.replace(/^\?/, ''), undefined, true)) as string;
    },
  };
}
