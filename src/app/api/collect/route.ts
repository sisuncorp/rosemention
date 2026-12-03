import { getIngestDb } from '@/db/client';
import { SHOP_ALLOWED_HOSTS, env } from '@/lib/config';
import { checkRate } from '@/lib/ingest/rateLimit';
import { clientIp, collectLids, hashIp, normalizeBatch } from '@/lib/ingest/normalize';
import { EnvelopeSchema, MAX_BODY_BYTES } from '@/lib/ingest/schema';
import { lookupLinks, storeBatch } from '@/lib/ingest/store';
import { isBot } from '@/lib/rules/ua';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function hostOf(v: string | null): string | null {
  if (!v) return null;
  try {
    return new URL(v).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function allowedHosts(): Set<string> {
  const set = new Set<string>(SHOP_ALLOWED_HOSTS);
  const app = hostOf(env().appOrigin);
  if (app) set.add(app);
  if (process.env.NODE_ENV !== 'production') {
    set.add('localhost');
    set.add('127.0.0.1');
  }
  return set;
}

function originAllowed(req: Request): string | null {
  const hosts = allowedHosts();
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const oh = hostOf(origin);
  if (oh && hosts.has(oh)) return origin;
  if (!oh) {
    const rh = hostOf(referer);
    if (rh && hosts.has(rh)) return new URL(referer!).origin;
  }
  return null;
}

function cors(origin: string | null): Record<string, string> {
  return origin
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' }
    : { 'Cache-Control': 'no-store' };
}

export async function OPTIONS(req: Request) {
  const origin = originAllowed(req);
  return new Response(null, {
    status: 204,
    headers: {
      ...cors(origin),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '86400',
    },
  });
}

/**
 * POST /api/collect. Always 204 except: 403 (origin), 413 (body > 64KB; we reject rather than
 * silently drop so oversize is visible in tests), 429 (rate limit). Internal errors -> 204.
 */
export async function POST(req: Request) {
  const origin = originAllowed(req);
  if (!origin) return new Response(null, { status: 403, headers: cors(null) });
  const headers = cors(origin);
  try {
    const now = new Date();
    const ip = clientIp(req.headers);
    const ipHash = hashIp(ip, env().ipHashSecret, now);
    if (!checkRate(ipHash)) return new Response(null, { status: 429, headers });

    const ua = req.headers.get('user-agent') ?? '';
    if (isBot(ua)) return new Response(null, { status: 204, headers });

    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > MAX_BODY_BYTES) return new Response(null, { status: 413, headers });
    const text = await req.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return new Response(null, { status: 413, headers });

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return new Response(null, { status: 204, headers });
    }
    const parsed = EnvelopeSchema.safeParse(json);
    if (!parsed.success) return new Response(null, { status: 204, headers });
    const envelope = parsed.data;

    const db = getIngestDb();
    const links = await lookupLinks(db, collectLids(envelope, envelope.events));
    const batch = normalizeBatch(envelope, envelope.events, {
      ua,
      ipHash,
      country: req.headers.get('x-vercel-ip-country'),
      region: req.headers.get('x-vercel-ip-country-region'),
      now,
      links,
    });
    await storeBatch(db, batch);
  } catch (e) {
    console.error('[collect] failed', e);
  }
  return new Response(null, { status: 204, headers });
}
