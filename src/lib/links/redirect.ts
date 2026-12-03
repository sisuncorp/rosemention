import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { linkClicks, links, type Link } from '@/db/schema';
import { SHOP_HOME_URL, env } from '@/lib/config';
import { clientIp, hashIp } from '@/lib/ingest/normalize';
import { isAllowedDestination } from '@/lib/rules/destination';
import { detectInapp, isBot, parseUa } from '@/lib/rules/ua';

export const REDIRECT_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer-when-downgrade',
} as const;

export function buildDestination(link: Link, lid: string | null): string {
  const u = new URL(link.destinationUrl);
  const add = (k: string, v: string | null) => {
    if (v && v.trim() && !u.searchParams.has(k)) u.searchParams.set(k, v.trim());
  };
  add('utm_source', link.utmSource);
  add('utm_medium', link.utmMedium);
  add('utm_campaign', link.utmCampaign);
  add('utm_content', link.utmContent);
  if (lid) u.searchParams.set('_lid', lid);
  return u.toString();
}

/** Resolves the redirect target for /r/[code]. Never throws; DB errors still yield a redirect. */
export async function resolveRedirect(req: Request, code: string): Promise<string> {
  let link: Link | undefined;
  try {
    if (!code || code.length > 64) return SHOP_HOME_URL;
    const [row] = await getDb().select().from(links).where(eq(links.code, code)).limit(1);
    link = row;
  } catch (e) {
    console.error('[r] lookup failed', e);
    return SHOP_HOME_URL;
  }
  if (!link || link.archivedAt) return SHOP_HOME_URL;
  if (!isAllowedDestination(link.destinationUrl)) return SHOP_HOME_URL;

  let lid: string | null = null;
  try {
    const ua = req.headers.get('user-agent') ?? '';
    const bot = isBot(ua);
    if (req.method !== 'HEAD') {
      const id = randomUUID();
      const parsed = parseUa(ua);
      await getDb()
        .insert(linkClicks)
        .values({
          id,
          linkId: link.id,
          ipHash: hashIp(clientIp(req.headers), env().ipHashSecret, new Date()),
          userAgent: ua.slice(0, 512),
          deviceType: parsed.deviceType,
          inapp: detectInapp(ua),
          referrer: req.headers.get('referer')?.slice(0, 2048) ?? null,
          isBot: bot,
        });
      if (!bot) lid = id;
    }
  } catch (e) {
    console.error('[r] click record failed', e);
    lid = null;
  }
  try {
    return buildDestination(link, lid);
  } catch {
    return SHOP_HOME_URL;
  }
}
