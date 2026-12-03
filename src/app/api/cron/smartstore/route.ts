import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/db/client';
import { env } from '@/lib/config';
import { syncSmartstore } from '@/lib/naver/sync';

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
  const result = await syncSmartstore(getDb(), { deadline: Date.now() + 50_000 });
  return Response.json(result, { status: result.status === 'error' ? 500 : 200 });
}
