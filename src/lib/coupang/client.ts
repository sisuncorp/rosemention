import crypto from 'node:crypto';

export const COUPANG_API_BASE = 'https://api-gateway.coupang.com';

export type CoupangCredentials = { accessKey: string; secretKey: string; vendorId: string };

type FetchLike = (url: string, init: { method?: string; headers?: Record<string, string> }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

/** Credentials from env (values trimmed), or null when the integration is not configured. */
export function coupangCredentials(): CoupangCredentials | null {
  const accessKey = process.env.COUPANG_API_KEY?.trim();
  const secretKey = process.env.COUPANG_SECRET_KEY?.trim();
  const vendorId = process.env.COUPANG_VENDOR_ID?.trim();
  if (!accessKey || !secretKey || !vendorId) return null;
  return { accessKey, secretKey, vendorId };
}

/** `yyMMdd'T'HHmmss'Z'` in UTC, e.g. 261103T012345Z. */
export function signedDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '').slice(2);
}

/** HMAC-SHA256 hex over `signedDate + METHOD + path + query` (query without the leading '?'). */
export function sign(secretKey: string, date: string, method: string, path: string, query: string): string {
  return crypto.createHmac('sha256', secretKey).update(date + method + path + query).digest('hex');
}

export function authorization(creds: CoupangCredentials, date: string, method: string, path: string, query: string): string {
  const signature = sign(creds.secretKey, date, method, path, query);
  return `CEA algorithm=HmacSHA256, access-key=${creds.accessKey}, signed-date=${date}, signature=${signature}`;
}

export class CoupangApiError extends Error {
  constructor(
    public status: number,
    message: string | undefined,
  ) {
    // Only status + Coupang's message (e.g. "Your ip address X is not allowed"): never the full payload.
    super(`coupang ${status}${message ? `: ${message}` : ''}`);
  }
}

/** True for the IP-whitelist rejection (HTTP 403, "Your ip address X is not allowed"). */
export function isCoupangIpError(message: string): boolean {
  return /coupang 403/.test(message) && /ip address|not allowed/i.test(message);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type CoupangClient = {
  vendorId: string;
  get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T>;
};

/** Signed GET client: 429/5xx -> retry twice; other non-2xx -> CoupangApiError. */
export function createCoupangClient(
  creds: CoupangCredentials,
  opts: { fetch?: FetchLike; now?: () => Date; retryDelayMs?: number } = {},
): CoupangClient {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const now = opts.now ?? (() => new Date());
  const retryDelayMs = opts.retryDelayMs ?? 500;
  return {
    vendorId: creds.vendorId,
    async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
      const query = qs.toString();
      for (let attempt = 0; ; attempt++) {
        const date = signedDate(now()); // fresh signature per attempt
        const res = await doFetch(`${COUPANG_API_BASE}${path}${query ? `?${query}` : ''}`, {
          method: 'GET',
          headers: {
            Authorization: authorization(creds, date, 'GET', path, query),
            'X-Requested-By': creds.vendorId,
            'Content-Type': 'application/json;charset=UTF-8',
          },
        });
        const text = await res.text().catch(() => '');
        let json: Record<string, unknown> | null = null;
        try {
          json = JSON.parse(text) as Record<string, unknown>;
        } catch {
          json = null;
        }
        if (res.status >= 200 && res.status < 300) return (json ?? {}) as T;
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        const msg = typeof json?.message === 'string' ? json.message : text.slice(0, 200) || undefined;
        throw new CoupangApiError(res.status, msg);
      }
    },
  };
}
