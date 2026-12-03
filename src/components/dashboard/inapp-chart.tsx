'use client';

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatNum, formatPct } from '@/lib/format';
import { CHART_COLORS } from './colors';

export type InappSlice = { label: string; sessions: number };

export function InappChart({ data }: { data: InappSlice[] }) {
  const total = data.reduce((s, d) => s + d.sessions, 0);
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="h-36 w-36 shrink-0" role="img" aria-label="인앱 브라우저 비중 도넛 차트">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart>
            <Pie data={data} dataKey="sessions" nameKey="label" innerRadius={42} outerRadius={64} paddingAngle={1} stroke="none">
              {data.map((_, i) => (
                <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v) => `${formatNum(Number(v))} 세션`} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span className="flex-1 truncate">{d.label}</span>
            <span className="tabular-nums text-muted-foreground">{formatNum(d.sessions)}</span>
            <span className="w-12 text-right tabular-nums">{formatPct(total ? d.sessions / total : 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
