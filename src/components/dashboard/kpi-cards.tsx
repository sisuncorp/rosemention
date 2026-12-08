import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatKrw, formatNum, formatPct } from '@/lib/format';
import type { VendorMode } from '@/lib/naver/vendor';
import { pctChange, type Kpis, type SmartstoreSplit, type Store, type StoreSales, type Supplement } from '@/lib/queries/dashboard';

export function Delta({ cur, prev, pp = false }: { cur: number; prev: number; pp?: boolean }) {
  if (pp) {
    const d = (cur - prev) * 100;
    if (Math.abs(d) < 0.05) return <span className="inline-flex items-center gap-0.5 text-muted-foreground"><Minus className="size-3" />0.0%p</span>;
    const up = d > 0;
    return (
      <span className={cn('inline-flex items-center gap-0.5', up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
        {up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
        {Math.abs(d).toFixed(1)}%p
      </span>
    );
  }
  const ch = pctChange(cur, prev);
  if (ch === null) return <span className="text-muted-foreground">이전 기간 없음</span>;
  if (Math.abs(ch) < 0.0005) return <span className="inline-flex items-center gap-0.5 text-muted-foreground"><Minus className="size-3" />0.0%</span>;
  const up = ch > 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5', up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
      {up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
      {Math.abs(ch * 100).toFixed(1)}%
    </span>
  );
}

export function KpiCards({
  cur,
  prev,
  store,
  ssSplit,
  vendorMode = 'include',
}: {
  cur: Kpis;
  prev: Kpis;
  store: Store;
  ssSplit?: SmartstoreSplit;
  vendorMode?: VendorMode;
}) {
  const cafe24Note = store === 'cafe24' ? undefined : '자사몰';
  // 방문 지표는 자사몰에서만 수집되므로 스마트스토어·쿠팡 보기에서는 매출·주문만 보여준다.
  const siteData = store === 'all' || store === 'cafe24';
  const ex = vendorMode === 'exclude' && (store === 'all' || store === 'smartstore') && !!ssSplit;
  const items = [
    {
      label: ex ? '매출 · 벤더 제외' : '매출',
      value: formatKrw(cur.revenue),
      delta: <Delta cur={cur.revenue} prev={prev.revenue} />,
    },
    {
      label: ex ? '주문 · 벤더 제외' : '주문',
      value: formatNum(cur.orders),
      delta: <Delta cur={cur.orders} prev={prev.orders} />,
    },
    { label: '구매전환율', note: cafe24Note, value: formatPct(cur.conversionRate, 2), delta: <Delta cur={cur.conversionRate} prev={prev.conversionRate} pp /> },
    { label: '방문자', note: cafe24Note, value: formatNum(cur.visitors), delta: <Delta cur={cur.visitors} prev={prev.visitors} /> },
    { label: '세션', note: cafe24Note, value: formatNum(cur.sessions), delta: <Delta cur={cur.sessions} prev={prev.sessions} /> },
    { label: '페이지뷰', note: cafe24Note, value: formatNum(cur.pageviews), delta: <Delta cur={cur.pageviews} prev={prev.pageviews} /> },
  ];
  const shown = siteData ? items : items.slice(0, 2);
  return (
    <div className={cn('grid grid-cols-2 gap-3', siteData && 'md:grid-cols-3 xl:grid-cols-6')}>
      {shown.map((it) => (
        <Card key={it.label} size="sm">
          <CardContent className="space-y-1">
            <div className="text-xs text-muted-foreground">
              {it.label}
              {it.note ? <span className="ml-1 opacity-70">· {it.note}</span> : null}
            </div>
            <div className="truncate text-xl font-semibold tabular-nums tracking-tight" title={String(it.value)}>{it.value}</div>
            <div className="text-xs tabular-nums">
              {it.delta} <span className="text-muted-foreground">직전 기간 대비</span>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** 매출 구성: KPI 카드 밖에서 몰별·벤더별 매출과 주문을 한 줄씩 보여준다. */
export function SalesBreakdown({
  store,
  sales,
  supplement,
  ssSplit,
  vendorMode = 'include',
}: {
  store: Store;
  sales: StoreSales;
  supplement: Supplement;
  ssSplit?: SmartstoreSplit;
  vendorMode?: VendorMode;
}) {
  type Row = { label: string; revenue: number; orders: number; sub?: boolean; note?: string };
  const rows: Row[] = [];
  const supp = (
    [
      ['간편결제 보충', supplement.easypay],
      ['자동결제', supplement.subscription],
    ] as const
  ).filter(([, x]) => x.orders > 0);
  if (store === 'all' || store === 'cafe24') {
    rows.push({
      label: '자사몰',
      revenue: sales.cafe24.revenue,
      orders: sales.cafe24.orders,
      note: supp.length ? `${supp.map(([l, x]) => `${l} ${formatKrw(x.revenue)}`).join(' · ')} 포함` : undefined,
    });
    for (const [l, x] of supp) rows.push({ label: l, revenue: x.revenue, orders: x.orders, sub: true });
  }
  const showSs = store === 'all' || store === 'smartstore';
  const ss = showSs ? ssSplit : undefined;
  if (ss) {
    rows.push({ label: '스마트스토어 총매출', revenue: ss.total.revenue, orders: ss.total.orders });
    rows.push({ label: '벤더', revenue: ss.vendor.revenue, orders: ss.vendor.orders, sub: true });
    rows.push({ label: '벤더 제외', revenue: ss.excl.revenue, orders: ss.excl.orders, sub: true });
  } else if (showSs) {
    rows.push({ label: '스마트스토어', revenue: sales.smartstore.revenue, orders: sales.smartstore.orders });
  }
  if (store === 'all' || store === 'coupang') {
    rows.push({ label: '쿠팡', revenue: sales.coupang.revenue, orders: sales.coupang.orders });
  }
  if (store === 'all' && ss) {
    const base = { revenue: sales.cafe24.revenue + sales.coupang.revenue, orders: sales.cafe24.orders + sales.coupang.orders };
    rows.push({ label: '전체 (벤더 포함)', revenue: base.revenue + ss.total.revenue, orders: base.orders + ss.total.orders });
    rows.push({ label: '전체 (벤더 제외)', revenue: base.revenue + ss.excl.revenue, orders: base.orders + ss.excl.orders });
  }
  if (rows.length < 2 && !rows.some((r) => r.note)) return null;
  return (
    <Card size="sm">
      <CardContent className="space-y-2">
        <div className="text-xs text-muted-foreground">
          매출 구성{vendorMode === 'exclude' && ss ? <span className="ml-1 opacity-70">· 위 카드는 벤더 제외 기준</span> : null}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {rows.map((r) => (
            <div key={r.label} className={cn('min-w-0', r.sub && 'border-l pl-3')} title={r.note}>
              <div className="whitespace-nowrap text-xs text-muted-foreground">{r.label}</div>
              <div className="whitespace-nowrap text-sm font-medium tabular-nums">
                {formatKrw(r.revenue)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">{formatNum(r.orders)}건</span>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
