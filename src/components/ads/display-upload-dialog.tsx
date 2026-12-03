'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { previewDisplayUploadAction, saveDisplayUploadAction } from '@/app/(admin)/ads/actions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { decodeCsvBytes } from '@/lib/ads/display-csv-decode';
import { formatKrw, formatNum } from '@/lib/format';
import type { UploadPreview } from '@/lib/queries/display-ads';

const MAX_BYTES = 2 * 1024 * 1024;

export function DisplayUploadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setText(null);
    setPreview(null);
    setError(null);
    setFileName('');
    if (input.current) input.current.value = '';
  }
  function close(o: boolean) {
    if (!o) reset();
    onOpenChange(o);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    setError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) return setError('.csv 파일만 올릴 수 있습니다. 엑셀에서 열었다면 CSV로 저장해 주세요.');
    if (file.size > MAX_BYTES) return setError('파일이 너무 큽니다(최대 2MB).');
    setFileName(file.name);
    const body = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
    setText(body);
    start(async () => {
      const res = await previewDisplayUploadAction(body);
      if (res.ok) setPreview(res.preview);
      else setError(res.error);
    });
  }

  function save() {
    if (!text) return;
    start(async () => {
      const res = await saveDisplayUploadAction(text);
      if (!res.ok) return setError(res.error);
      const span = res.dateFrom === res.dateTo ? res.dateFrom : `${res.dateFrom} ~ ${res.dateTo}`;
      toast.success(`업로드 성공 — ${formatNum(res.saved)}행 저장 (${span}, 캠페인 ${formatNum(res.campaigns)}개)`, {
        description: res.overwritten ? `기존 ${formatNum(res.overwritten)}행을 덮어썼습니다.` : undefined,
        duration: 8000,
      });
      close(false);
      router.refresh();
    });
  }

  const canSave = !!preview && preview.errors.length === 0 && !pending;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>디스플레이 광고 CSV 업로드</DialogTitle>
          <DialogDescription>GFA 보고서 CSV(엑셀에서 열 수 있는 파일)를 올려주세요. 같은 날짜·캠페인 ID는 덮어씁니다. 파일은 서버에 저장되지 않습니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <input ref={input} type="file" accept=".csv,text/csv" onChange={onFile} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-background file:px-3 file:py-1.5" />
          {pending && !preview && <p className="text-muted-foreground">{fileName ? `${fileName} 확인 중…` : '처리 중…'}</p>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {preview && (
            <div className="space-y-3">
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['행 수', `${formatNum(preview.rowCount)}행`],
                  ['기간', preview.dateFrom === preview.dateTo ? preview.dateFrom : `${preview.dateFrom} ~ ${preview.dateTo}`],
                  ['캠페인', `${formatNum(preview.campaigns.length)}개`],
                  ['덮어쓸 행', `${formatNum(preview.overwriteCount)}행`],
                  ['총 비용', formatKrw(preview.totals.cost)],
                  ['노출 / 클릭', `${formatNum(preview.totals.impressions)} / ${formatNum(preview.totals.clicks)}`],
                  ['총 전환매출', formatKrw(preview.totals.convRevenue)],
                  ['구매완료 매출', formatKrw(preview.totals.purchaseRevenue)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg border p-2">
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="font-medium tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <div className="mb-1 text-xs text-muted-foreground">캠페인별</div>
                <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs">
                  {preview.campaigns.map((c) => (
                    <li key={c.id} className="flex justify-between gap-3">
                      <span className="truncate">{c.name}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {c.rows}일 · {formatKrw(c.cost)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {preview.overwriteCount > 0 && (
                <div>
                  <div className="mb-1 text-xs text-amber-600 dark:text-amber-400">기존 데이터를 덮어쓰는 행 (비용: 기존 → 새 값)</div>
                  <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs">
                    {preview.overwrites.map((o) => (
                      <li key={`${o.date}|${o.campaignId}`} className="flex justify-between gap-3">
                        <span className="truncate">
                          {o.date} · {o.name} ({o.oldSource === 'manual' ? '수기' : '업로드'})
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatKrw(o.oldCost)} → {formatKrw(o.newCost)}
                        </span>
                      </li>
                    ))}
                    {preview.overwriteCount > preview.overwrites.length && <li className="text-muted-foreground">외 {formatNum(preview.overwriteCount - preview.overwrites.length)}행</li>}
                  </ul>
                </div>
              )}
              {preview.errors.length > 0 && (
                <div role="alert">
                  <div className="mb-1 text-xs text-destructive">오류 {formatNum(preview.errors.length)}건 — 고친 뒤 다시 올려주세요. (오류가 있으면 저장할 수 없습니다)</div>
                  <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs">
                    {preview.errors.slice(0, 100).map((er, i) => (
                      <li key={i}>
                        {er.line}행: {er.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            취소
          </Button>
          <Button type="button" onClick={save} disabled={!canSave}>
            {pending && preview ? '저장 중…' : '저장'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
