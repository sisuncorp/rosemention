import { APP_NAME } from '@/lib/brand';
import { LinksTable } from '@/components/links/links-table';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { env } from '@/lib/config';
import { formatKst } from '@/lib/format';
import { listLinks } from '@/lib/queries/links';

export const metadata = { title: `추적 링크 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const archived = (Array.isArray(sp.archived) ? sp.archived[0] : sp.archived) === '1';
  const list = await listLinks(getDb(), { archived });
  const rows = list.map((l) => ({
    id: l.id,
    code: l.code,
    name: l.name,
    destinationUrl: l.destinationUrl,
    channel: l.channel,
    utmSource: l.utmSource,
    utmMedium: l.utmMedium,
    utmCampaign: l.utmCampaign,
    utmContent: l.utmContent,
    createdAt: formatKst(l.createdAt).slice(0, 10),
    clicks: l.clicks,
    orders: l.orders,
    revenue: l.revenue,
  }));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">추적 링크{archived ? ' (보관됨)' : ''}</h1>
      <LinksTable rows={rows} origin={env().appOrigin} archived={archived} />
    </div>
  );
}
