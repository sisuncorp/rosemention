'use client';

import { useState, useTransition } from 'react';
import { Pencil, Trash2, Upload, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { deleteDisplayRowAction } from '@/app/(admin)/ads/actions';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ChevronDown } from 'lucide-react';
import { formatKrw, formatNum } from '@/lib/format';
import type { DisplayDetailRow } from '@/lib/queries/display-ads';
import { DisplayManualDialog, emptyManual, type ManualForm } from './display-manual-dialog';
import { DisplayUploadDialog } from './display-upload-dialog';

const plain = (n: number) => String(Math.round(n * 100) / 100);

export function DisplayAdsPanel({ details, today }: { details: DisplayDetailRow[]; today: string }) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [manual, setManual] = useState<{ form: ManualForm; n: number } | null>(null);
  const [pending, start] = useTransition();

  function edit(r: DisplayDetailRow) {
    setManual((m) => ({
      n: (m?.n ?? 0) + 1,
      form: {
        editing: true,
        date: r.date,
        campaignName: r.campaignName,
        campaignId: r.campaignId,
        cost: plain(r.cost),
        impressions: plain(r.impressions),
        clicks: plain(r.clicks),
        conversions: plain(r.conversions),
        convRevenue: plain(r.convRevenue),
        purchaseRevenue: plain(r.purchaseRevenue),
      },
    }));
  }
  function remove(r: DisplayDetailRow) {
    if (!window.confirm(`${r.date} · ${r.campaignName} 행을 삭제할까요?`)) return;
    start(async () => {
      const res = await deleteDisplayRowAction(r.date, r.campaignId);
      if (res.ok) toast.success('삭제했습니다.');
      else toast.error(res.error);
    });
  }

  return (
    <Card>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-1.5 text-base font-medium">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            성과형 광고 데이터 관리
          </span>
          <span className="text-xs text-muted-foreground">CSV 업로드 · 수기 입력 · 입력 내역 (펼치기)</span>
        </summary>
      <CardContent className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            성과형 디스플레이 광고(GFA·ADVoost)는 API가 없어 보고서 CSV 업로드 또는 수기 입력으로 관리합니다. 모두 스마트스토어 광고비로 집계되며, 숫자는 위 대시보드에 합쳐집니다.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setUploadOpen(true)}>
              <Upload /> CSV 업로드
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setManual((m) => ({ n: (m?.n ?? 0) + 1, form: emptyManual(today) }))}>
              <Plus /> 수기 입력
            </Button>
          </div>
        </div>
        {details.length === 0 && <p className="text-sm text-muted-foreground">선택한 기간에 입력된 성과형 광고 데이터가 없습니다.</p>}

        {details.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-medium">일별 입력 내역</h3>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">날짜</th>
                    <th className="px-3 font-medium">캠페인</th>
                    <th className="px-3 text-right font-medium">비용</th>
                    <th className="px-3 text-right font-medium">클릭</th>
                    <th className="px-3 text-right font-medium">전환매출</th>
                    <th className="px-3 font-medium">출처</th>
                    <th className="pl-3" />
                  </tr>
                </thead>
                <tbody>
                  {details.map((r) => (
                    <tr key={`${r.date}|${r.campaignId}`} className="border-b last:border-0 hover:bg-muted/50">
                      <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{r.date}</td>
                      <td className="max-w-64 truncate px-3" title={r.campaignName}>
                        {r.campaignName}
                      </td>
                      <td className="whitespace-nowrap px-3 text-right tabular-nums">{formatKrw(r.cost)}</td>
                      <td className="whitespace-nowrap px-3 text-right tabular-nums">{formatNum(r.clicks)}</td>
                      <td className="whitespace-nowrap px-3 text-right tabular-nums">{formatKrw(r.convRevenue)}</td>
                      <td className="whitespace-nowrap px-3 text-xs text-muted-foreground">{r.source === 'manual' ? '수기' : '업로드'}</td>
                      <td className="whitespace-nowrap pl-3 text-right">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="수정" onClick={() => edit(r)}>
                          <Pencil />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="삭제" disabled={pending} onClick={() => remove(r)}>
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {details.length >= 1000 && <p className="text-xs text-muted-foreground">최근 1,000행만 표시합니다. 기간을 좁혀 주세요.</p>}
          </section>
        )}
      </CardContent>
      </details>

      <DisplayUploadDialog open={uploadOpen} onOpenChange={setUploadOpen} />
      {manual && <DisplayManualDialog key={manual.n} open onOpenChange={(o) => !o && setManual(null)} initial={manual.form} max={today} />}
    </Card>
  );
}
