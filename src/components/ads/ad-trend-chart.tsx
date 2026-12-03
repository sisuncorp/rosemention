'use client';

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AdDaily } from '@/lib/queries/ad-performance';
import { formatKrw } from '@/lib/format';
import { CHART_COLORS } from '@/components/dashboard/colors';

const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });

export function AdTrendChart({ data }: { data: AdDaily[] }) {
  return (
    <div className="h-72 w-full" role="img" aria-label="일별 비용과 전환매출 추이 차트">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.12} vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11 }} tickLine={false} minTickGap={16} />
          <YAxis yAxisId="cost" orientation="left" tickFormatter={(v: number) => compact.format(v)} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} />
          <YAxis yAxisId="revenue" orientation="right" tickFormatter={(v: number) => compact.format(v)} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} />
          <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v) => formatKrw(Number(v))} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="cost" dataKey="cost" name="비용" fill={CHART_COLORS[2]} fillOpacity={0.8} radius={[3, 3, 0, 0]} maxBarSize={36} />
          <Line yAxisId="revenue" dataKey="convRevenue" name="전환매출" stroke={CHART_COLORS[0]} strokeWidth={2} dot={data.length <= 31} type="monotone" />
          <Line yAxisId="revenue" dataKey="purchaseRevenue" name="구매완료 전환매출" stroke={CHART_COLORS[1]} strokeWidth={2} strokeDasharray="5 3" dot={false} type="monotone" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
