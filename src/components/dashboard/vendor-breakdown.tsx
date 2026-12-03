'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatKrw, formatNum } from '@/lib/format';
import { sortRows, type SortState } from '@/components/ui/sortable-table';
import type { VendorBreakdown, VendorBreakdownRow, VendorGroupTotals } from '@/lib/queries/vendor-breakdown';

type Tab = 'vendor' | 'nonVendor';
type Key = 'productName' | 'orders' | 'quantity' | 'revenue';

const inflowText = (r: VendorBreakdownRow) => r.inflows.map((i) => `${i.path} ${formatNum(i.orders)}`).join(' · ') || '-';

function Table({ rows, totals, vendor }: { rows: VendorBreakdownRow[]; totals: VendorGroupTotals; vendor: boolean }) {
  const [sort, setSort] = useState<SortState>({ key: 'revenue', dir: 'desc' });
  const sorted = useMemo(() => {
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const asSort = rows.map((r) => ({ id: r.key, cells: { productName: r.productName, orders: r.orders, quantity: r.quantity, revenue: r.revenue } }));
    return sortRows(asSort, sort).map((s) => byKey.get(s.id)!);
  }, [rows, sort]);
  const shown = sorted;

  if (!rows.length) return <p className="py-4 text-center text-sm text-muted-foreground">해당 기간에 {vendor ? '벤더' : '벤더 제외'} 주문이 없습니다.</p>;

  const toggle = (key: Key) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'productName' ? 'asc' : 'desc' }));
  const head = (key: Key, label: string, numeric = false) => {
    const active = sort?.key === key;
    const Icon = !active ? ArrowUpDown : sort.dir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <th aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined} className={cn('whitespace-nowrap px-3 py-2 font-medium', numeric && 'text-right')}>
        <button type="button" onClick={() => toggle(key)} className={cn('inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground', active && 'text-foreground', numeric && 'flex-row-reverse')}>
          {label}
          <Icon className={cn('size-3', !active && 'opacity-40')} aria-hidden />
        </button>
      </th>
    );
  };

  return (
    // Fixed-height scroll area: header and totals stay pinned, only the rows scroll.
    <div className="max-h-[28rem] overflow-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
          <tr className="border-b text-left text-xs text-muted-foreground">
            {head('productName', '상품명')}
            {vendor ? <th className="whitespace-nowrap px-3 py-2 font-medium">판단 근거</th> : null}
            <th className="whitespace-nowrap px-3 py-2 font-medium">주요 유입경로</th>
            {head('orders', '주문', true)}
            {head('quantity', '수량', true)}
            {head('revenue', '매출', true)}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.key} className="border-b align-top hover:bg-muted/50">
              <td className="min-w-48 max-w-96 break-words px-3 py-2" title={r.productName}>
                {r.productName}
              </td>
              {vendor ? (
                <td className="whitespace-nowrap px-3 py-2">
                  <span className="rounded-full border bg-muted px-2 py-0.5 text-xs">{r.reason}</span>
                </td>
              ) : null}
              <td className="min-w-40 max-w-80 break-words px-3 py-2 text-xs text-muted-foreground" title={inflowText(r)}>
                {inflowText(r)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatNum(r.orders)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatNum(r.quantity)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatKrw(r.revenue)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 z-10 bg-card shadow-[0_-1px_0_var(--border)]">
          <tr className="font-medium">
            <td className="px-3 py-2" colSpan={vendor ? 3 : 2}>
              합계 (상품 {formatNum(rows.length)}종)
            </td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatNum(totals.orders)}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatNum(totals.quantity)}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatKrw(totals.productRevenue)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** 스마트스토어 벤더 / 벤더 제외 주문이 어떤 상품·유입경로인지 보여주는 상세 표. 합계는 KPI와 같은 정의. */
export function VendorBreakdownSection({ data }: { data: VendorBreakdown }) {
  const [tab, setTab] = useState<Tab>('vendor');
  const { vendor, nonVendor, all } = data.totals;
  const tabs: Array<[Tab, string]> = [
    ['vendor', `벤더 (${formatNum(vendor.orders)}건 · ${formatKrw(vendor.revenue)})`],
    ['nonVendor', `벤더 제외 (${formatNum(nonVendor.orders)}건 · ${formatKrw(nonVendor.revenue)})`],
  ];
  const t = tab === 'vendor' ? vendor : nonVendor;
  return (
    <div className="space-y-3">
      <div className="inline-flex flex-wrap rounded-lg border bg-background p-0.5 text-xs" role="tablist">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn('rounded-md px-2.5 py-1', tab === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            {label}
          </button>
        ))}
      </div>
      <Table key={tab} rows={tab === 'vendor' ? data.vendor : data.nonVendor} totals={t} vendor={tab === 'vendor'} />
      <p className="text-xs text-muted-foreground">
        이 그룹 매출 {formatKrw(t.revenue)} = 상품 {formatKrw(t.productRevenue)} + 배송비 {formatKrw(t.deliveryFee)}.
      </p>
      <p className="text-xs text-muted-foreground">
        총매출 {formatKrw(all.revenue)} = 벤더 {formatKrw(vendor.revenue)} + 벤더 제외 {formatKrw(nonVendor.revenue)} (배송비는 각 그룹에 포함, 전체 배송비 {formatKrw(all.deliveryFee)}).
        주문 수는 같은 주문에 벤더·일반 상품이 섞이면 양쪽에 모두 잡힐 수 있습니다.
      </p>
    </div>
  );
}
