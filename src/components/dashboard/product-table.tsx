'use client';

import { Fragment, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatKrw, formatNum } from '@/lib/format';
import { sortRows, type SortState } from '@/components/ui/sortable-table';
import type { Store } from '@/lib/queries/dashboard';
import type { ProductPart, ProductRow } from '@/lib/queries/products';

type Col = { key: 'views' | 'addToCarts' | 'orders' | 'revenue'; label: string; krw?: boolean };
const ALL_COLS: Col[] = [
  { key: 'views', label: '조회' },
  { key: 'addToCarts', label: '장바구니' },
  { key: 'orders', label: '주문' },
  { key: 'revenue', label: '매출', krw: true },
];

const cell = (v: number, krw?: boolean) => (krw ? formatKrw(v) : formatNum(v));
const cleanName = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * Top products with both stores merged. Clicking a product name expands its 자사몰 / 스마트스토어 split
 * (조회·장바구니 exist only for 자사몰, which the tracker sees).
 */
export function ProductTable({ rows, store }: { rows: ProductRow[]; store: Store }) {
  const cols = store === 'smartstore' ? ALL_COLS.filter((c) => c.key === 'orders' || c.key === 'revenue') : ALL_COLS;
  const [sort, setSort] = useState<SortState>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const sorted = useMemo(() => {
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const asSort = rows.map((r) => ({ id: r.key, cells: { name: r.name, views: r.views, addToCarts: r.addToCarts, orders: r.orders, revenue: r.revenue } }));
    return sortRows(asSort, sort).map((s) => byKey.get(s.id)!);
  }, [rows, sort]);

  if (!rows.length) return <p className="py-4 text-center text-sm text-muted-foreground">데이터가 없습니다.</p>;

  const toggleSort = (key: string, text: boolean) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: text ? 'asc' : 'desc' }));
  const toggleOpen = (key: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const header = (key: string, label: string, numeric: boolean) => {
    const active = sort?.key === key;
    const Icon = !active ? ArrowUpDown : sort.dir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <th
        key={key}
        aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined}
        className={cn('whitespace-nowrap py-2 font-medium', numeric ? 'pl-3 text-right' : 'pr-3')}
      >
        <button
          type="button"
          onClick={() => toggleSort(key, !numeric)}
          className={cn('inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground', active && 'text-foreground', numeric && 'flex-row-reverse')}
        >
          {label}
          <Icon className={cn('size-3', !active && 'opacity-40')} aria-hidden />
        </button>
      </th>
    );
  };

  // "자사몰: 카라멜 소파 01 외 2개"; every merged store name is in the tooltip.
  const partRow = (label: string, p: ProductPart | null, cafe24: boolean) =>
    p ? (
      <tr className="bg-muted/40 text-xs text-muted-foreground">
        <td className="max-w-0 truncate py-1.5 pl-9 pr-3" title={p.names.map(cleanName).join('\n')}>
          <span className="font-medium text-foreground/80">{label}:</span> {p.names.length ? cleanName(p.names[0]) : '-'}
          {p.names.length > 1 ? <span className="ml-1 opacity-70">외 {p.names.length - 1}개</span> : null}
        </td>
        {cols.map((c) => (
          <td key={c.key} className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">
            {!cafe24 && (c.key === 'views' || c.key === 'addToCarts') ? '-' : cell(p[c.key], c.krw)}
          </td>
        ))}
      </tr>
    ) : null;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {header('name', '상품', false)}
            {cols.map((c) => header(c.key, c.label, true))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => {
            const isOpen = open.has(r.key);
            const both = !!r.cafe24 && !!r.smartstore;
            return (
              <Fragment key={r.key}>
                <tr className="border-b last:border-0 hover:bg-muted/50">
                  <td className="max-w-80 py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleOpen(r.key)}
                      aria-expanded={isOpen}
                      className="flex w-full min-w-0 items-center gap-1.5 text-left"
                      title={`${r.name}\n누르면 자사몰과 스마트스토어 수치를 나눠 봅니다`}
                    >
                      <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                      <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} aria-hidden />
                      <span className="truncate font-medium hover:underline">{r.name}</span>
                      {both && store === 'all' ? (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">통합</span>
                      ) : null}
                    </button>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">
                      {cell(r[c.key], c.krw)}
                    </td>
                  ))}
                </tr>
                {isOpen ? (
                  <>
                    {partRow('자사몰', r.cafe24, true)}
                    {partRow('스마트스토어', r.smartstore, false)}
                  </>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
