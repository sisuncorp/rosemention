'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatKrw, formatNum, formatPct } from '@/lib/format';

export type CellFormat = 'text' | 'num' | 'krw' | 'pct0' | 'pct1' | 'pct2';
export type SortColumn = { key: string; label: string; format?: CellFormat; className?: string };
export type SortRow = {
  id: string;
  cells: Record<string, string | number | null>;
  /** Link for the first column. */
  href?: string;
  /** Tooltip for the first column. */
  title?: string;
};
type Dir = 'asc' | 'desc';

function show(v: string | number | null, f: CellFormat = 'text'): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  switch (f) {
    case 'num':
      return formatNum(n);
    case 'krw':
      return formatKrw(n);
    case 'pct0':
      return formatPct(n, 0);
    case 'pct1':
      return formatPct(n, 1);
    case 'pct2':
      return formatPct(n, 2);
    default:
      return String(v);
  }
}

export type SortState = { key: string; dir: Dir } | null;

/** Stable sort by one cell; nulls always last. `null` state keeps the given order. */
export function sortRows(rows: SortRow[], sort: SortState): SortRow[] {
  if (!sort) return rows;
  const sign = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((x, y) => {
    const a = x.cells[sort.key];
    const b = y.cells[sort.key];
    if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
    if (b === null || b === undefined) return -1;
    return sign * compare(a, b);
  });
}

function compare(a: string | number, b: string | number): number {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'ko');
}

/**
 * Table whose column headers toggle sorting (numbers start descending, text ascending).
 * Rows arrive in the server's order, which is shown until a header is clicked.
 */
export function SortableTable({
  columns,
  rows,
  rank = false,
  empty = '데이터가 없습니다.',
  maxHeight,
}: {
  columns: SortColumn[];
  rows: SortRow[];
  rank?: boolean;
  empty?: string;
  /** Fixed max height (CSS length): the body scrolls and the header stays pinned. */
  maxHeight?: string;
}) {
  const [sort, setSort] = useState<SortState>(null);
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);

  if (!rows.length) return <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p>;

  const toggle = (c: SortColumn) =>
    setSort((s) =>
      s?.key === c.key ? { key: c.key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key: c.key, dir: (c.format ?? 'text') === 'text' ? 'asc' : 'desc' },
    );

  return (
    <div className={cn('overflow-x-auto', maxHeight && 'overflow-y-auto')} style={maxHeight ? { maxHeight } : undefined}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {columns.map((c, i) => {
              const numeric = (c.format ?? 'text') !== 'text';
              const active = sort?.key === c.key;
              const Icon = !active ? ArrowUpDown : sort.dir === 'desc' ? ArrowDown : ArrowUp;
              return (
                <th
                  key={c.key}
                  aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined}
                  className={cn(
                    'whitespace-nowrap py-2 font-medium',
                    maxHeight && 'sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]',
                    i === 0 ? 'pr-3' : i === columns.length - 1 ? cn('pl-3', maxHeight && 'pr-3') : 'px-3', numeric && 'text-right', c.className)}
                >
                  <button
                    type="button"
                    onClick={() => toggle(c)}
                    className={cn('inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground', active && 'text-foreground', numeric && 'flex-row-reverse')}
                  >
                    {c.label}
                    <Icon className={cn('size-3', !active && 'opacity-40')} aria-hidden />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, idx) => (
            <tr key={r.id} className="border-b last:border-0 hover:bg-muted/50">
              {columns.map((c, i) => {
                const numeric = (c.format ?? 'text') !== 'text';
                const text = show(r.cells[c.key], c.format);
                return (
                  <td
                    key={c.key}
                    className={cn('py-2', i === 0 ? 'max-w-64 truncate pr-3' : i === columns.length - 1 ? cn('pl-3', maxHeight && 'pr-3') : 'px-3', numeric && 'whitespace-nowrap text-right tabular-nums', c.className)}
                    title={i === 0 ? (r.title ?? text) : undefined}
                  >
                    {i === 0 && rank ? <span className="mr-2 text-xs tabular-nums text-muted-foreground">{idx + 1}</span> : null}
                    {i === 0 && r.href ? (
                      <Link className="font-medium hover:underline" href={r.href}>
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
