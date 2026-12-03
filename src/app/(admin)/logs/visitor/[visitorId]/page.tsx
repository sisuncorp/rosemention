import { APP_NAME } from '@/lib/brand';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EventBadge } from '@/components/logs/log-table';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { formatKst, formatKrw, inappLabel } from '@/lib/format';
import { getVisitorTimeline } from '@/lib/queries/logs';

export const metadata = { title: `방문자 타임라인 · ${APP_NAME}` };

export default async function Page({ params }: { params: Promise<{ visitorId: string }> }) {
  await requireAdmin();
  const visitorId = decodeURIComponent((await params).visitorId);
  const { sessions, events } = await getVisitorTimeline(getDb(), visitorId);
  const bySession = new Map<string, typeof events>();
  for (const e of events) bySession.set(e.sessionId, [...(bySession.get(e.sessionId) ?? []), e]);

  return (
    <div className="space-y-4">
      <div>
        <Link href="/logs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> 데이터 수집 로그
        </Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">방문자 타임라인</h1>
        <p className="break-all font-mono text-xs text-muted-foreground">{visitorId}</p>
      </div>

      {sessions.length === 0 && events.length === 0 && (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">이 방문자의 기록이 없습니다.</CardContent></Card>
      )}

      {sessions.map((s) => (
        <Card key={s.sessionId} size="sm">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">{formatKst(s.startedAt)}</span>
              {s.channel && <Badge variant="secondary">{s.channel}</Badge>}
              {s.inapp && <Badge variant="outline">{inappLabel(s.inapp)}</Badge>}
              {s.hasPurchase && <Badge className="bg-emerald-600 text-white">구매 {formatKrw(s.revenue)}</Badge>}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              랜딩 {s.landingPath ?? '-'} · 페이지뷰 {s.pageviews} · 세션 {s.sessionId.slice(0, 8)}
            </p>
          </CardHeader>
          <CardContent>
            <ol className="divide-y text-sm">
              {(bySession.get(s.sessionId) ?? []).map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">{formatKst(e.receivedAt).slice(11)}</span>
                  <EventBadge type={e.eventType} />
                  <span className="min-w-0 flex-1 truncate" title={e.url ?? ''}>{e.path ?? e.url}</span>
                  {e.engagedMs ? <span className="text-xs text-muted-foreground">{Math.round(e.engagedMs / 1000)}초</span> : null}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
