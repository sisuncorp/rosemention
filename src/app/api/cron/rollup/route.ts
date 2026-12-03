import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/db/client';
import { env } from '@/lib/config';
import { kstDate } from '@/lib/ingest/normalize';
import { purgeOld, rollupDay } from '@/lib/stats/rollup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = env().cronSecret;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const now = new Date();
    const override = new URL(req.url).searchParams.get('date');
    const date = override && /^\d{4}-\d{2}-\d{2}$/.test(override) ? override : kstDate(new Date(now.getTime() - 86400_000));
    const db = getDb();
    await rollupDay(db, date);
    const purged = await purgeOld(db, now);
    return Response.json({ ok: true, date, purged });
  } catch (e) {
    console.error('[cron] rollup failed', e);
    return Response.json({ ok: false, error: 'failed' }, { status: 500 });
  }
}
