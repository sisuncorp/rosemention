'use client';

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DailyPoint, Store } from '@/lib/queries/dashboard';
import { formatKrw, formatNum } from '@/lib/format';
import { CHART_COLORS } from './colors';

const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });

export function TrendChart({ data, store = 'cafe24' }: { data: DailyPoint[]; store?: Store }) {
  return (
    <div className="h-72 w-full" role="img" aria-label="일별 매출과 주문 추이 차트">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11 }} tickLine={false} minTickGap={16} />
          <YAxis yAxisId="orders" orientation="left" allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={32} />
          <YAxis yAxisId="revenue" orientation="right" tickFormatter={(v: number) => compact.format(v)} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            contentStyle={{ fontSize: 12, borderRadius: 8 }}
            formatter={(v, name) => (String(name).includes('매출') ? formatKrw(Number(v)) : `${formatNum(Number(v))}건`)}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {store === 'all' ? (
            <>
              <Bar yAxisId="revenue" stackId="rev" dataKey="cafe24Revenue" name="자사몰 매출" fill={CHART_COLORS[0]} fillOpacity={0.85} maxBarSize={36} />
              <Bar yAxisId="revenue" stackId="rev" dataKey="smartstoreRevenue" name="스마트스토어 매출" fill={CHART_COLORS[1]} fillOpacity={0.85} maxBarSize={36} />
              <Bar yAxisId="revenue" stackId="rev" dataKey="coupangRevenue" name="쿠팡 매출" fill={CHART_COLORS[3]} fillOpacity={0.85} radius={[3, 3, 0, 0]} maxBarSize={36} />
              <Line yAxisId="orders" dataKey="orders" name="주문" stroke={CHART_COLORS[2]} strokeWidth={2} dot={data.length <= 31} type="monotone" />
            </>
          ) : (
            <>
              <Bar yAxisId="orders" dataKey="orders" name="주문" fill={CHART_COLORS[1]} fillOpacity={0.8} radius={[3, 3, 0, 0]} maxBarSize={36} />
              <Line yAxisId="revenue" dataKey="revenue" name="매출" stroke={CHART_COLORS[0]} strokeWidth={2} dot={data.length <= 31} type="monotone" />
            </>
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
