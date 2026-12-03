import { APP_NAME } from '@/lib/brand';
import { after } from 'next/server';
import { ChartTypeSwitch } from '@/components/charts/chart-type-switch';
import { ChartView } from '@/components/charts/chart-view';
import { ChartsPeriodFilter } from '@/components/charts/charts-period-filter';
import { MetricTree } from '@/components/charts/metric-tree';
import { SavedViews } from '@/components/charts/saved-views';
import { getDb } from '@/db/client';
import { searchAdCredentials } from '@/lib/ads/client';
import { maybeSyncAds } from '@/lib/ads/sync';
import { requireAdmin } from '@/lib/auth/session';
import { maybeSyncCafe24 } from '@/lib/cafe24/sync';
import { getChartData } from '@/lib/charts/data';
import { parseMetricIds } from '@/lib/charts/metrics';
import { parseChartType, rangeToParam } from '@/lib/charts/url';
import { naverCredentials } from '@/lib/naver/client';
import { maybeSyncSmartstore } from '@/lib/naver/sync';
import { listViews } from '@/lib/queries/chart-views';
import { resolveRange, todayKst } from '@/lib/queries/range';

export const metadata = { title: `맞춤 그래프 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const range = resolveRange({ range: one(sp.range), from: one(sp.from), to: one(sp.to) });
  const metricIds = parseMetricIds(one(sp.m));
  const chart = parseChartType(one(sp.chart));
  const rangeParam = rangeToParam(range);
  const db = getDb();
  // 홈 대시보드·/ads 와 같은 최신성: 오래된 동기화는 백그라운드로 갱신
  const background = (p: Promise<unknown>) => after(() => p);
  await Promise.all([
    naverCredentials() !== null ? maybeSyncSmartstore(db, { background }) : null,
    maybeSyncCafe24(db, { background }),
    searchAdCredentials() !== null ? maybeSyncAds(db, { background }) : null,
  ]);
  const [data, views] = await Promise.all([getChartData(db, range, metricIds), listViews(db)]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">맞춤 그래프</h1>
        <ChartsPeriodFilter range={range} metricIds={metricIds} max={todayKst()} chart={chart} />
      </div>
      <SavedViews
        views={views.map((v) => ({ id: v.id, name: v.name, metrics: v.metrics, range: v.range, chart: v.chart }))}
        current={metricIds}
        rangeParam={rangeParam}
        chart={chart}
      />
      <MetricTree selected={metricIds} rangeParam={rangeParam} chart={chart} />
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">그래프 종류</span>
        <ChartTypeSwitch chart={chart} metricIds={metricIds} rangeParam={rangeParam} />
      </div>
      <ChartView data={data} ids={metricIds} chart={chart} />
      <p className="text-xs text-muted-foreground">
        모든 숫자는 홈 대시보드·네이버 광고 화면과 같은 정의를 씁니다(KST 일 기준). 지표 이름에 마우스를 올리면 정확한 산식이 보입니다. 비율 지표는 하루치 분자·분모를 합한 뒤 나눕니다.
      </p>
    </div>
  );
}
