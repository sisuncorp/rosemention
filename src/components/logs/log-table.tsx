'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatKst, inappLabel } from '@/lib/format';

/** Serializable event row (dates as ISO strings). */
export type LogRowView = {
  id: number;
  receivedAt: string;
  occurredAt: string | null;
  eventType: string;
  visitorId: string;
  sessionId: string;
  isNewVisitor: boolean;
  visitCount: number;
  url: string | null;
  path: string | null;
  title: string | null;
  pageType: string | null;
  prevPath: string | null;
  engagedMs: number | null;
  referrer: string | null;
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  clickIds: Record<string, string> | null;
  inapp: string | null;
  linkClickId: string | null;
  channel: string | null;
  deviceType: string | null;
  os: string | null;
  osVersion: string | null;
  browser: string | null;
  browserVersion: string | null;
  userAgent: string | null;
  country: string | null;
  region: string | null;
  ipHash: string | null;
  props: Record<string, unknown> | null;
};

const EVENT_STYLE: Record<string, string> = {
  purchase: 'bg-emerald-600 text-white',
  add_to_cart: 'bg-amber-500 text-white',
  begin_checkout: 'bg-violet-600 text-white',
};

export function EventBadge({ type }: { type: string }) {
  return EVENT_STYLE[type] ? <Badge className={EVENT_STYLE[type]}>{type}</Badge> : <Badge variant="secondary">{type}</Badge>;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2 border-b py-1.5 text-xs last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all">{value}</dd>
    </div>
  );
}

export function LogDetailBody({ e }: { e: LogRowView }) {
  return (
    <div className="space-y-3 overflow-y-auto px-4 pb-4">
      <dl>
        <Row label="ID" value={e.id} />
        <Row label="수신 시각 (KST)" value={formatKst(e.receivedAt)} />
        <Row label="브라우저 시각" value={e.occurredAt ? formatKst(e.occurredAt) : null} />
        <Row label="이벤트" value={e.eventType} />
        <Row label="페이지 종류" value={e.pageType} />
        <Row label="URL" value={e.url} />
        <Row label="경로" value={e.path} />
        <Row label="제목" value={e.title} />
        <Row label="이전 경로" value={e.prevPath} />
        <Row label="체류(ms)" value={e.engagedMs} />
        <Row label="채널" value={e.channel} />
        <Row label="인앱" value={inappLabel(e.inapp)} />
        <Row label="referrer" value={e.referrer} />
        <Row label="referrer host" value={e.referrerHost} />
        <Row label="utm_source" value={e.utmSource} />
        <Row label="utm_medium" value={e.utmMedium} />
        <Row label="utm_campaign" value={e.utmCampaign} />
        <Row label="utm_term" value={e.utmTerm} />
        <Row label="utm_content" value={e.utmContent} />
        <Row label="click_ids" value={e.clickIds && Object.keys(e.clickIds).length ? <pre className="whitespace-pre-wrap">{JSON.stringify(e.clickIds, null, 2)}</pre> : null} />
        <Row label="link_click_id" value={e.linkClickId} />
        <Row label="방문자 ID" value={e.visitorId} />
        <Row label="세션 ID" value={e.sessionId} />
        <Row label="신규 방문" value={e.isNewVisitor ? '예' : '아니오'} />
        <Row label="방문 횟수" value={e.visitCount} />
        <Row label="기기" value={e.deviceType} />
        <Row label="OS" value={[e.os, e.osVersion].filter(Boolean).join(' ')} />
        <Row label="브라우저" value={[e.browser, e.browserVersion].filter(Boolean).join(' ')} />
        <Row label="user agent" value={e.userAgent} />
        <Row label="국가 / 지역" value={[e.country, e.region].filter(Boolean).join(' / ')} />
        <Row label="ip hash" value={e.ipHash} />
      </dl>
      {e.props && Object.keys(e.props).length > 0 && (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">props</div>
          <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2 text-xs">{JSON.stringify(e.props, null, 2)}</pre>
        </div>
      )}
      <Button render={<Link href={`/logs/visitor/${encodeURIComponent(e.visitorId)}`} />} nativeButton={false} variant="outline" size="sm">
        이 방문자 타임라인
      </Button>
    </div>
  );
}

export function LogTable({ rows }: { rows: LogRowView[] }) {
  const [sel, setSel] = useState<LogRowView | null>(null);
  return (
    <>
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>시각 (KST)</TableHead>
              <TableHead>이벤트</TableHead>
              <TableHead>페이지 종류</TableHead>
              <TableHead>채널</TableHead>
              <TableHead>인앱</TableHead>
              <TableHead>기기</TableHead>
              <TableHead>방문자</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  조건에 맞는 로그가 없습니다.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                role="button"
                className="cursor-pointer"
                onClick={() => setSel(r)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setSel(r);
                  }
                }}
              >
                <TableCell className="tabular-nums whitespace-nowrap">{formatKst(r.receivedAt)}</TableCell>
                <TableCell><EventBadge type={r.eventType} /></TableCell>
                <TableCell>{r.pageType}</TableCell>
                <TableCell>{r.channel}</TableCell>
                <TableCell>{r.inapp ? inappLabel(r.inapp) : <span className="text-muted-foreground">-</span>}</TableCell>
                <TableCell>{r.deviceType}</TableCell>
                <TableCell className="font-mono text-xs">{r.visitorId.slice(0, 8)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Sheet open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>이벤트 상세</SheetTitle>
            <SheetDescription>{sel ? `${sel.eventType} · ${formatKst(sel.receivedAt)}` : ''}</SheetDescription>
          </SheetHeader>
          {sel && <LogDetailBody e={sel} />}
        </SheetContent>
      </Sheet>
    </>
  );
}
