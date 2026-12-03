'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { archiveLinkAction } from '@/app/(admin)/links/actions';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatKrw, formatNum } from '@/lib/format';
import { shortUrl } from '@/lib/queries/link-presets';
import { CopyButton } from './copy-button';
import { EMPTY_LINK, LinkDialog, type LinkFormValues } from './link-dialog';

export type LinkRowView = {
  id: number;
  code: string;
  name: string;
  destinationUrl: string;
  channel: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  createdAt: string; // yyyy-MM-dd
  clicks: number;
  orders: number;
  revenue: number;
};

export function LinksTable({ rows, origin, archived }: { rows: LinkRowView[]; origin: string; archived: boolean }) {
  const [dlg, setDlg] = useState<{ key: number; initial: LinkFormValues } | null>(null);
  const [pending, start] = useTransition();

  const openNew = () => setDlg({ key: Date.now(), initial: EMPTY_LINK });
  const openEdit = (l: LinkRowView) =>
    setDlg({
      key: Date.now(),
      initial: {
        id: l.id,
        name: l.name,
        destinationUrl: l.destinationUrl,
        channel: l.channel,
        utmSource: l.utmSource ?? '',
        utmMedium: l.utmMedium ?? '',
        utmCampaign: l.utmCampaign ?? '',
        utmContent: l.utmContent ?? '',
        code: l.code,
      },
    });

  function toggleArchive(l: LinkRowView) {
    if (!archived && !window.confirm(`"${l.name}" 링크를 보관할까요? 보관하면 짧은 링크가 쇼핑몰 메인으로 이동합니다.`)) return;
    start(async () => {
      const res = await archiveLinkAction(l.id, !archived);
      if (res.ok) toast.success(archived ? '보관을 해제했습니다.' : '링크를 보관했습니다.');
      else toast.error(res.error ?? '처리하지 못했습니다.');
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button render={<Link href={archived ? '/links' : '/links?archived=1'} />} nativeButton={false} variant="outline" size="sm">
          {archived ? '사용 중인 링크 보기' : '보관된 링크 보기'}
        </Button>
        {!archived && (
          <Button size="sm" onClick={openNew}>
            <Plus /> 새 링크 만들기
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>이름</TableHead>
              <TableHead>짧은 링크</TableHead>
              <TableHead>채널</TableHead>
              <TableHead>캠페인</TableHead>
              <TableHead className="text-right">클릭</TableHead>
              <TableHead className="text-right">주문</TableHead>
              <TableHead className="text-right">매출</TableHead>
              <TableHead>생성일</TableHead>
              <TableHead className="text-right">관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  {archived ? '보관된 링크가 없습니다.' : '아직 만든 추적 링크가 없습니다. "새 링크 만들기"로 시작하세요.'}
                </TableCell>
              </TableRow>
            )}
            {rows.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="max-w-[14rem] truncate font-medium" title={l.destinationUrl}>{l.name}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <code className="text-xs">{shortUrl(origin, l.code)}</code>
                    <CopyButton text={shortUrl(origin, l.code)} label="짧은 링크 복사" iconOnly />
                  </div>
                </TableCell>
                <TableCell>{l.channel}</TableCell>
                <TableCell>{l.utmCampaign}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNum(l.clicks)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNum(l.orders)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatKrw(l.revenue)}</TableCell>
                <TableCell className="tabular-nums">{l.createdAt}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(l)}>
                      <Pencil /> 수정
                    </Button>
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => toggleArchive(l)}>
                      {archived ? <ArchiveRestore /> : <Archive />} {archived ? '해제' : '보관'}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">클릭은 봇을 제외한 수이며, 주문·매출은 해당 링크로 유입된 세션(마지막 유입) 기준입니다.</p>

      {dlg && (
        <LinkDialog
          key={dlg.key}
          open
          onOpenChange={(o) => !o && setDlg(null)}
          initial={dlg.initial}
          origin={origin}
        />
      )}
    </>
  );
}
