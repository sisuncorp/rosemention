import { SortableTable } from '@/components/ui/sortable-table';
import { KIND_LABEL, type AdPerfRow } from '@/lib/queries/ad-performance';

const STORE_LABEL: Record<string, string> = { cafe24: '자사몰', smartstore: '스마트스토어' };

export function AdCampaignTable({ rows }: { rows: AdPerfRow[] }) {
  return (
    <SortableTable
      empty="조건에 맞는 캠페인 데이터가 없습니다."
      columns={[
        { key: 'kind', label: '광고 종류', className: 'text-muted-foreground' },
        { key: 'ctype', label: '캠페인 유형', className: 'text-muted-foreground' },
        { key: 'name', label: '캠페인' },
        { key: 'store', label: '몰', className: 'text-muted-foreground' },
        { key: 'cost', label: '비용', format: 'krw' },
        { key: 'impressions', label: '노출', format: 'num' },
        { key: 'clicks', label: '클릭', format: 'num' },
        { key: 'ctr', label: 'CTR', format: 'pct2' },
        { key: 'cpc', label: 'CPC', format: 'krw' },
        { key: 'conversions', label: '전환', format: 'num' },
        { key: 'convRevenue', label: '전환매출', format: 'krw' },
        { key: 'roas', label: 'ROAS', format: 'pct0' },
        { key: 'purchases', label: '구매완료', format: 'num' },
        { key: 'purchaseRevenue', label: '구매완료 매출', format: 'krw' },
        { key: 'purchaseRoas', label: '구매완료 ROAS', format: 'pct0' },
      ]}
      rows={rows.map((r) => ({
        id: r.id,
        cells: {
          kind: KIND_LABEL[r.kind],
          ctype: r.ctypeLabel,
          name: r.name,
          store: STORE_LABEL[r.store] ?? r.store,
          cost: r.cost,
          impressions: r.impressions,
          clicks: r.clicks,
          ctr: r.ctr,
          cpc: Math.round(r.cpc),
          conversions: Math.round(r.conversions),
          convRevenue: r.convRevenue,
          roas: r.roas,
          purchases: Math.round(r.purchases),
          purchaseRevenue: r.purchaseRevenue,
          purchaseRoas: r.purchaseRoas,
        },
      }))}
    />
  );
}
