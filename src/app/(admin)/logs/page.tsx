import { APP_NAME } from '@/lib/brand';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LogFilterForm } from '@/components/logs/log-filters';
import { LogTable } from '@/components/logs/log-table';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { SessionTable } from '@/components/logs/session-table';
import { toLogView } from '@/lib/queries/log-view';
import { listSessions } from '@/lib/queries/log-sessions';
import { filtersToParams, getFilterOptions, listLogs, parseLogFilters } from '@/lib/queries/logs';

export const metadata = { title: `데이터 수집 로그 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const f = parseLogFilters(sp);
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const view = first(sp.view) === 'events' ? 'events' : 'sessions';
  const db = getDb();
  const options = await getFilterOptions(db);

  const params = filtersToParams(f);
  const exportHref = `/api/logs/export?${params.toString()}`;
  const viewHref = (v: string) => {
    const p = new URLSearchParams(params);
    p.set('view', v);
    return `/logs?${p.toString()}`;
  };

  let table: React.ReactNode;
  let count: number;
  let cursor: string | null = null;
  let nextCursor: string | null = null;
  if (view === 'events') {
    const raw = Number(first(sp.cursor));
    const c = Number.isInteger(raw) && raw > 0 ? raw : null;
    cursor = c ? String(c) : null;
    const res = await listLogs(db, f, { cursor: c });
    nextCursor = res.nextCursor ? String(res.nextCursor) : null;
    count = res.rows.length;
    table = <LogTable rows={res.rows.map(toLogView)} />;
  } else {
    cursor = first(sp.cursor) ?? null;
    const res = await listSessions(db, f, { cursor });
    nextCursor = res.nextCursor;
    count = res.rows.length;
    table = <SessionTable rows={res.rows.map((r) => ({ ...r, startedAt: r.startedAt.toISOString() }))} />;
  }
  params.set('view', view);
  const nextParams = new URLSearchParams(params);
  if (nextCursor) nextParams.set('cursor', nextCursor);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">데이터 수집 로그</h1>
        <Button render={<a href={exportHref} download />} nativeButton={false} variant="outline" size="sm">
          <Download /> CSV 내보내기
        </Button>
      </div>
      <div className="inline-flex rounded-lg bg-muted p-0.5 text-sm" role="tablist">
        {([['sessions', '방문 단위'], ['events', '이벤트 단위']] as const).map(([v, label]) => (
          <Link
            key={v}
            href={viewHref(v)}
            role="tab"
            aria-selected={view === v}
            className={`rounded-md px-3 py-1 ${view === v ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {label}
          </Link>
        ))}
      </div>
      <LogFilterForm f={f} channels={options.channels} view={view} />
      {table}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{count}{view === 'events' ? '행' : '개 방문'} 표시 (50{view === 'events' ? '행' : '개'} 단위, 최신순)</span>
        <div className="flex gap-2">
          {cursor && (
            <Button render={<Link href={`/logs?${params.toString()}`} />} nativeButton={false} variant="outline" size="sm">
              처음으로
            </Button>
          )}
          {nextCursor && (
            <Button render={<Link href={`/logs?${nextParams.toString()}`} />} nativeButton={false} variant="outline" size="sm">
              다음
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
