'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { deleteChartViewAction, saveChartViewAction } from '@/app/(admin)/charts/actions';
import { Button } from '@/components/ui/button';
import { MAX_VIEW_NAME, CHART_TYPE_LABELS, chartsQuery, parseChartType, type ChartType } from '@/lib/charts/url';

export type ViewChip = { id: number; name: string; metrics: string[]; range: string; chart?: string | null };

export function SavedViews({ views, current, rangeParam, chart }: { views: ViewChip[]; current: string[]; rangeParam: string; chart: ChartType }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  function save() {
    startTransition(async () => {
      const res = await saveChartViewAction({ name, metrics: current, range: rangeParam, chart });
      if (res.ok) {
        toast.success('보기를 저장했습니다.');
        setNaming(false);
        setName('');
        router.refresh();
      } else toast.error(res.error);
    });
  }
  function remove(v: ViewChip) {
    if (!window.confirm(`"${v.name}" 보기를 삭제할까요? 모든 관리자에게서 사라집니다.`)) return;
    startTransition(async () => {
      const res = await deleteChartViewAction(v.id);
      if (res.ok) {
        toast.success('삭제했습니다.');
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">저장된 보기</span>
      {views.length === 0 ? <span className="text-xs text-muted-foreground">없음</span> : null}
      {views.map((v) => (
        <span key={v.id} className="inline-flex items-center overflow-hidden rounded-full border bg-background text-sm">
          <button
            type="button"
            className="px-3 py-1 hover:bg-muted"
            title={`${v.metrics.length}개 지표 · ${v.range} · ${CHART_TYPE_LABELS[parseChartType(v.chart)]}`}
            onClick={() => router.push(`/charts?${chartsQuery(v.metrics, v.range, parseChartType(v.chart))}`)}
          >
            {v.name}
          </button>
          <button type="button" aria-label={`${v.name} 삭제`} disabled={pending} className="border-l px-1.5 py-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(v)}>
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      {naming ? (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            value={name}
            maxLength={MAX_VIEW_NAME}
            onChange={(e) => setName(e.target.value)}
            placeholder="보기 이름"
            aria-label="보기 이름"
            className="h-8 w-40 rounded-lg border bg-background px-2 text-sm"
          />
          <Button type="submit" size="sm" disabled={pending || !name.trim()}>저장</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setNaming(false)}>취소</Button>
        </form>
      ) : (
        <Button variant="outline" size="sm" disabled={!current.length} onClick={() => setNaming(true)}>
          <Save /> 보기 저장
        </Button>
      )}
    </div>
  );
}
