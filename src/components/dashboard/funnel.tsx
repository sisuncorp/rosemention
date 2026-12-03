import { formatNum, formatPct } from '@/lib/format';
import type { FunnelStep } from '@/lib/queries/dashboard';
import { CHART_COLORS } from './colors';

export function Funnel({ steps }: { steps: FunnelStep[] }) {
  const max = Math.max(1, ...steps.map((s) => s.sessions));
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={s.key}>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span>{s.label}</span>
            <span className="tabular-nums font-medium">{formatNum(s.sessions)}</span>
          </div>
          <div className="h-5 rounded bg-muted">
            <div
              className="h-5 rounded"
              style={{ width: `${(s.sessions / max) * 100}%`, background: CHART_COLORS[0], opacity: 1 - i * 0.15, minWidth: s.sessions ? 2 : 0 }}
            />
          </div>
          {s.stepRate !== null && (
            <div className="mt-1 text-xs tabular-nums text-muted-foreground">
              이전 단계 대비 {formatPct(s.stepRate)} · 이탈 {formatPct(s.dropOff ?? 0)}
            </div>
          )}
        </li>
      ))}
      <li className="text-xs text-muted-foreground">단계별 고유 세션 수 기준</li>
    </ol>
  );
}
