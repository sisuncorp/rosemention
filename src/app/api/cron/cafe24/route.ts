import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/db/client';
import { syncCafe24 } from '@/lib/cafe24/sync';
import { env } from '@/lib/config';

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
  const result = await syncCafe24(getDb());
  return Response.json(result, { status: result.status === 'error' ? 500 : 200 });
}
