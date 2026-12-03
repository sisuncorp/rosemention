import { cookies } from 'next/headers';
import { getDb } from '@/db/client';
import { getCurrentAdmin } from '@/lib/auth/session';
import { CAFE24_STATE_COOKIE, cafe24Config, exchangeCode } from '@/lib/cafe24/client';
import { syncCafe24 } from '@/lib/cafe24/sync';
import { env } from '@/lib/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  const origin = env().appOrigin;
  const back = (result: string) => Response.redirect(`${origin}/settings?cafe24=${encodeURIComponent(result)}`, 302);
  if (!(await getCurrentAdmin())) return Response.redirect(`${origin}/login`, 302);
  const cfg = cafe24Config();
  if (!cfg) return back('not_configured');

  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get(CAFE24_STATE_COOKIE)?.value;
  jar.delete({ name: CAFE24_STATE_COOKIE, path: '/api/cafe24' });
  if (url.searchParams.get('error')) return back(url.searchParams.get('error') ?? 'denied');
  const code = url.searchParams.get('code');
  if (!code || !expected || url.searchParams.get('state') !== expected) return back('invalid_state');

  try {
    const db = getDb();
    await exchangeCode(db, cfg, code);
    await syncCafe24(db);
    return back('connected');
  } catch (e) {
    console.error('[cafe24] oauth callback failed:', e instanceof Error ? e.message : e);
    return back('exchange_failed');
  }
}
