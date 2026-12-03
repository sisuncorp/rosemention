import Link from 'next/link';
import { cn } from '@/lib/utils';
import { SortableTable, type SortColumn } from '@/components/ui/sortable-table';
import type { VendorMode } from '@/lib/naver/vendor';
import type { Attribution, ChannelRow, Store } from '@/lib/queries/dashboard';
import type { ResolvedRange } from '@/lib/queries/range';

export function AttrToggle({ attr, range, store, vendor = 'include' }: { attr: Attribution; range: ResolvedRange; store: Store; vendor?: VendorMode }) {
  const base = `${range.key === 'custom' ? `from=${range.from}&to=${range.to}` : `range=${range.key}`}${store === 'all' ? '' : `&store=${store}`}${vendor === 'exclude' ? '&vendor=exclude' : ''}`;
  return (
    <div className="inline-flex rounded-lg border bg-background p-0.5 text-xs">
      {(
        [
          ['last', '마지막 유입'],
          ['first', '첫 유입'],
        ] as const
      ).map(([k, label]) => (
        <Link
          key={k}
          href={`/?${base}&attr=${k}`}
          aria-current={attr === k ? 'true' : undefined}
          className={cn('rounded-md px-2.5 py-1', attr === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

const CHANNEL_COLUMNS: SortColumn[] = [
  { key: 'channel', label: '채널' },
  { key: 'sessions', label: '세션', format: 'num' },
  { key: 'orders', label: '주문', format: 'num' },
  { key: 'revenue', label: '매출', format: 'krw' },
  { key: 'conversionRate', label: '전환율', format: 'pct2' },
];

export function ChannelTable({ rows, range }: { rows: ChannelRow[]; range: ResolvedRange }) {
  return (
    <SortableTable
      maxHeight="22rem"
      columns={CHANNEL_COLUMNS}
      rows={rows.map((r) => ({
        id: r.channel,
        href: `/logs?channel=${encodeURIComponent(r.channel)}&from=${range.from}&to=${range.to}`,
        cells: { channel: r.channel, sessions: r.sessions, orders: r.orders, revenue: r.revenue, conversionRate: r.conversionRate },
      }))}
    />
  );
}
