import { SortableTable } from '@/components/ui/sortable-table';
import { formatNum, formatPct } from '@/lib/format';
import type { CampaignRow, DeviceRow, RegionRow } from '@/lib/queries/dashboard';
import { CHART_COLORS } from './colors';

function CampaignList({ title, label, rows }: { title: string; label: string; rows: CampaignRow[] }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h4>
      <SortableTable
        columns={[
          { key: 'name', label, className: 'max-w-32' },
          { key: 'sessions', label: '세션', format: 'num' },
          { key: 'orders', label: '주문', format: 'num' },
          { key: 'revenue', label: '매출', format: 'krw' },
        ]}
        rows={rows.map((r) => ({ id: r.name, cells: { name: r.name, sessions: r.sessions, orders: r.orders, revenue: r.revenue } }))}
      />
    </div>
  );
}

export function CampaignLists({ campaigns, links }: { campaigns: CampaignRow[]; links: CampaignRow[] }) {
  return (
    <div className="space-y-4">
      <CampaignList title="추적 링크" label="링크" rows={links} />
      <CampaignList title="UTM 캠페인" label="캠페인" rows={campaigns} />
    </div>
  );
}

const DEVICE_LABEL: Record<string, string> = { mobile: '모바일', desktop: 'PC', tablet: '태블릿', unknown: '알 수 없음' };

export function DeviceRegion({ devices, regions }: { devices: DeviceRow[]; regions: RegionRow[] }) {
  const total = devices.reduce((s, d) => s + d.sessions, 0);
  const maxRegion = Math.max(1, ...regions.map((r) => r.sessions));
  return (
    <div className="space-y-4">
      <div>
        <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">기기</h4>
        {devices.length === 0 ? (
          <p className="text-sm text-muted-foreground">데이터가 없습니다.</p>
        ) : (
          <>
            <div className="flex h-3 overflow-hidden rounded bg-muted" role="img" aria-label="기기 비중">
              {devices.map((d, i) => (
                <div key={d.device} style={{ width: `${(d.sessions / total) * 100}%`, background: CHART_COLORS[i % CHART_COLORS.length] }} />
              ))}
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {devices.map((d, i) => (
                <li key={d.device} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                  <span className="flex-1">{DEVICE_LABEL[d.device] ?? d.device}</span>
                  <span className="tabular-nums text-muted-foreground">{formatNum(d.sessions)}</span>
                  <span className="w-12 text-right tabular-nums">{formatPct(d.sessions / total)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div>
        <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">지역 TOP</h4>
        {regions.length === 0 ? (
          <p className="text-sm text-muted-foreground">데이터가 없습니다.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {regions.map((r) => (
              <li key={r.region}>
                <div className="flex justify-between">
                  <span>{r.region}</span>
                  <span className="tabular-nums text-muted-foreground">{formatNum(r.sessions)}</span>
                </div>
                <div className="mt-0.5 h-1.5 rounded bg-muted">
                  <div className="h-1.5 rounded" style={{ width: `${(r.sessions / maxRegion) * 100}%`, background: CHART_COLORS[1] }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
