import { APP_SLUG } from '@/lib/brand';
import { getDb } from '@/db/client';
import { getCurrentAdmin } from '@/lib/auth/session';
import { formatKst } from '@/lib/format';
import { parseLogFilters, streamLogsCsv } from '@/lib/queries/logs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) return new Response('Unauthorized', { status: 401 });

  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const filters = parseLogFilters(sp);
  const gen = streamLogsCsv(getDb(), filters);
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await gen.next();
        if (done) controller.close();
        else controller.enqueue(enc.encode(value));
      } catch (e) {
        controller.error(e);
      }
    },
    async cancel() {
      await gen.return(undefined);
    },
  });
  const stamp = formatKst(new Date()).slice(0, 10);
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${APP_SLUG}-logs-${filters.from}_${filters.to}-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
