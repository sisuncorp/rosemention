import { APP_NAME } from '@/lib/brand';
import { after } from 'next/server';
import { AdCampaignTable } from '@/components/ads/ad-campaign-table';
import { AdCtypeFilter, AdTypeFilter } from '@/components/ads/ad-filters';
import { AdKpiCards } from '@/components/ads/ad-kpi-cards';
import { AdTrendChart } from '@/components/ads/ad-trend-chart';
import { DisplayAdsPanel } from '@/components/ads/display-ads-panel';
import { PeriodFilter } from '@/components/dashboard/period-filter';
import { StoreFilter, SyncStatus } from '@/components/dashboard/store-filter';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getDb } from '@/db/client';
import { searchAdCredentials } from '@/lib/ads/client';
import { getAdsSyncState, maybeSyncAds } from '@/lib/ads/sync';
import { requireAdmin } from '@/lib/auth/session';
import { getAdPerformance, parseAdType, parseCtype } from '@/lib/queries/ad-performance';
import { STORES, parseStore } from '@/lib/queries/dashboard';
import { getDisplayDetails } from '@/lib/queries/display-ads';
import { resolveRange, todayKst } from '@/lib/queries/range';

export const metadata = { title: `네이버 광고 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const range = resolveRange({ range: one(sp.range), from: one(sp.from), to: one(sp.to) });
  const parsedStore = parseStore(one(sp.store));
  const store = parsedStore === 'coupang' ? 'all' : parsedStore; // 쿠팡 광고 데이터는 없음
  const type = parseAdType(one(sp.type));
  const ctype = parseCtype(type, one(sp.ctype));
  const db = getDb();
  const configured = searchAdCredentials() !== null;
  if (configured) await maybeSyncAds(db, { background: (p) => after(() => p) });
  const [perf, syncState, details] = await Promise.all([
    getAdPerformance(db, range, range.prev, { store, type, ctype }),
    getAdsSyncState(db),
    getDisplayDetails(db, range, 'all'),
  ]);
  // 필터 전환 시 유지할 파라미터(몰·기간은 각 컨트롤이 직접 다룬다)
  const extra: Record<string, string> = {
    ...(type !== 'all' ? { type } : {}),
    ...(type !== 'all' && ctype !== 'all' ? { ctype } : {}),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">네이버 광고</h1>
        <div className="flex flex-wrap items-center gap-2">
          <StoreFilter store={store} range={range} attr="last" path="/ads" extra={extra} stores={STORES.filter(([k]) => k !== 'coupang')} />
          <PeriodFilter range={range} attr="last" store={store} max={todayKst()} path="/ads" extra={extra} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AdTypeFilter type={type} store={store} range={range} availability={perf.availability} />
        <AdCtypeFilter type={type} ctype={ctype} store={store} range={range} availability={perf.availability} />
        <span className="ml-auto">
          {configured ? (
            <SyncStatus state={syncState} label="네이버 검색광고" />
          ) : (
            <span className="text-xs text-muted-foreground">NAVER_API_KEY / NAVER_SECRET_KEY / NAVER_CUSTOMER_ID가 설정되지 않았습니다.</span>
          )}
        </span>
      </div>

      <AdKpiCards cur={perf.totals} prev={perf.prevTotals} type={type} />

      <Card>
        <CardHeader>
          <CardTitle>비용 · 전환매출 추이</CardTitle>
        </CardHeader>
        <CardContent>
          <AdTrendChart data={perf.daily} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>캠페인별 성과</CardTitle>
        </CardHeader>
        <CardContent>
          <AdCampaignTable rows={perf.campaigns} />
        </CardContent>
      </Card>

      <DisplayAdsPanel details={details} today={todayKst()} />
      <p className="text-xs text-muted-foreground">
        검색광고는 네이버 검색광고 API, 성과형광고는 업로드·수기 입력 데이터이며 성과형광고는 전부 스마트스토어로 집계됩니다. 전환·전환매출은 광고 클릭 후 전환 추적 기준입니다. 구매완료는 검색광고 전환상세 보고서(직접+간접 전환 합)에서 가져오며 네이버가 보고서를 45일만 보관해 그 이전 기간은 0으로 보일 수 있습니다. 비율(CTR·CPC·ROAS)은 합계끼리 나눈 값입니다. 검색광고의 몰 구분은 캠페인 이름으로 정합니다.
      </p>
    </div>
  );
}
