import { NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { getCurrentAdmin } from '@/lib/auth/session';
import { toLogView } from '@/lib/queries/log-view';
import { getSessionEvents } from '@/lib/queries/log-sessions';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const admin = await getCurrentAdmin();
  if (!admin) return new Response('Unauthorized', { status: 401 });
  const { sessionId } = await params;
  const rows = await getSessionEvents(getDb(), decodeURIComponent(sessionId));
  return NextResponse.json({ events: rows.map(toLogView) }, { headers: { 'Cache-Control': 'no-store' } });
}
