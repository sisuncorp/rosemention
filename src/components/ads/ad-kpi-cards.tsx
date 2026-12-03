import { Card, CardContent } from '@/components/ui/card';
import { Delta } from '@/components/dashboard/kpi-cards';
import { formatKrw, formatNum, formatPct } from '@/lib/format';
import type { AdTotals, AdTypeFilter } from '@/lib/queries/ad-performance';

export function AdKpiCards({ cur, prev, type }: { cur: AdTotals; prev: AdTotals; type: AdTypeFilter }) {
  const d = (k: keyof AdTotals, pp = false) => <Delta cur={cur[k]} prev={prev[k]} pp={pp} />;
  const items: { label: string; value: string; delta: React.ReactNode }[] = [
    { label: '총비용', value: formatKrw(cur.cost), delta: d('cost') },
    { label: '노출수', value: formatNum(cur.impressions), delta: d('impressions') },
    { label: '클릭수', value: formatNum(cur.clicks), delta: d('clicks') },
    { label: '클릭률(CTR)', value: formatPct(cur.ctr, 2), delta: d('ctr', true) },
    { label: '평균 CPC', value: formatKrw(cur.cpc), delta: d('cpc') },
    ...(type === 'display' ? [{ label: '평균 CPM', value: formatKrw(cur.cpm), delta: d('cpm') }] : []),
    { label: '전환수', value: formatNum(Math.round(cur.conversions)), delta: d('conversions') },
    { label: '전환매출', value: formatKrw(cur.convRevenue), delta: d('convRevenue') },
    { label: 'ROAS', value: formatPct(cur.roas, 0), delta: d('roas') },
    { label: '구매완료 수', value: formatNum(Math.round(cur.purchases)), delta: d('purchases') },
    { label: '구매완료 전환매출', value: formatKrw(cur.purchaseRevenue), delta: d('purchaseRevenue') },
    { label: '구매완료 ROAS', value: formatPct(cur.purchaseRoas, 0), delta: d('purchaseRoas') },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((it) => (
        <Card key={it.label} size="sm">
          <CardContent className="space-y-1">
            <div className="text-xs text-muted-foreground">{it.label}</div>
            <div className="truncate text-xl font-semibold tabular-nums tracking-tight">{it.value}</div>
            <div className="text-xs tabular-nums">
              {it.delta} <span className="text-muted-foreground">직전 기간 대비</span>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
