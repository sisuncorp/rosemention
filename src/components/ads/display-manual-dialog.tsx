'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveDisplayManualAction } from '@/app/(admin)/ads/actions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type ManualForm = {
  editing: boolean;
  date: string;
  campaignName: string;
  campaignId: string;
  cost: string;
  impressions: string;
  clicks: string;
  conversions: string;
  convRevenue: string;
  purchaseRevenue: string;
};

export const emptyManual = (date: string): ManualForm => ({
  editing: false,
  date,
  campaignName: '',
  campaignId: '',
  cost: '',
  impressions: '',
  clicks: '',
  conversions: '',
  convRevenue: '',
  purchaseRevenue: '',
});

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function DisplayManualDialog({
  open,
  onOpenChange,
  initial,
  max,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: ManualForm;
  max: string;
}) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof ManualForm) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const num = (k: keyof ManualForm, label: string, step = '1') => (
    <Field label={label}>
      <Input type="number" inputMode="decimal" min={0} step={step} value={v[k] as string} onChange={set(k)} placeholder="0" />
    </Field>
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const blank = (s: string) => (s.trim() === '' ? '0' : s);
      const res = await saveDisplayManualAction({
        editing: v.editing,
        date: v.date,
        campaignName: v.campaignName,
        campaignId: v.campaignId,
        cost: blank(v.cost),
        impressions: blank(v.impressions),
        clicks: blank(v.clicks),
        conversions: blank(v.conversions),
        convRevenue: blank(v.convRevenue),
        purchaseRevenue: blank(v.purchaseRevenue),
      });
      if (!res.ok) return setError(res.error);
      toast.success(v.editing ? '수정했습니다.' : '추가했습니다.');
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-3">
          <DialogHeader>
            <DialogTitle>{v.editing ? '디스플레이 광고 수정' : '디스플레이 광고 수기 입력'}</DialogTitle>
            <DialogDescription>하루 단위로 캠페인별 성과를 입력합니다. 모두 스마트스토어 광고비로 집계됩니다.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Field label="날짜 (필수)">
              <Input type="date" value={v.date} max={max} onChange={set('date')} required disabled={v.editing} />
            </Field>
            <Field label="캠페인 ID (선택)" hint={v.editing ? undefined : '비우면 이름으로 manual-… ID를 만듭니다.'}>
              <Input value={v.campaignId} onChange={set('campaignId')} maxLength={200} disabled={v.editing} />
            </Field>
          </div>
          <Field label="캠페인 이름 (필수)">
            <Input value={v.campaignName} onChange={set('campaignName')} required maxLength={200} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {num('cost', '비용 (원)', '0.01')}
            {num('impressions', '노출')}
            {num('clicks', '클릭')}
            {num('conversions', '전환', '0.01')}
            {num('convRevenue', '전환매출 (원)', '0.01')}
            {num('purchaseRevenue', '구매완료 매출 (원)', '0.01')}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              취소
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? '저장 중…' : '저장'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
