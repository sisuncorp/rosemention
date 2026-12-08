import { APP_NAME } from '@/lib/brand';
import Link from 'next/link';
import { after } from 'next/server';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AttrToggle, ChannelTable } from '@/components/dashboard/channel-table';
import { Funnel } from '@/components/dashboard/funnel';
import { InappChart } from '@/components/dashboard/inapp-chart';
import { KpiCards, SalesBreakdown } from '@/components/dashboard/kpi-cards';
import { Cafe24Only, StoreFilter, SyncStatus, VendorFilter } from '@/components/dashboard/store-filter';
import { PeriodFilter } from '@/components/dashboard/period-filter';
import { TrendChart } from '@/components/dashboard/trend-chart';
import { ProductTable } from '@/components/dashboard/product-table';
import { CampaignLists, DeviceRegion } from '@/components/dashboard/top-lists';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { inappLabel } from '@/lib/format';
import { maybeSyncCafe24 } from '@/lib/cafe24/sync';
import { naverCredentials } from '@/lib/naver/client';
import { parseVendor } from '@/lib/naver/vendor';
import { getSmartstoreSyncState, maybeSyncSmartstore } from '@/lib/naver/sync';
import { coupangCredentials } from '@/lib/coupang/client';
import { getCoupangSyncState } from '@/lib/coupang/sync';
import { getVendorBreakdown } from '@/lib/queries/vendor-breakdown';
import { VendorBreakdownSection } from '@/components/dashboard/vendor-breakdown';
import { getDashboard, parseStore, type Attribution } from '@/lib/queries/dashboard';
import { resolveRange, todayKst } from '@/lib/queries/range';

export const metadata = { title: `홈 대시보드 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  const range = resolveRange({ range: one(sp.range), from: one(sp.from), to: one(sp.to) });
  const attr: Attribution = one(sp.attr) === 'first' ? 'first' : 'last';
  const store = parseStore(one(sp.store));
  const vendor = store === 'cafe24' || store === 'coupang' ? 'include' : parseVendor(one(sp.vendor));
  const db = getDb();
  const naverOn = naverCredentials() !== null;
  const background = (p: Promise<unknown>) => after(() => p);
  await Promise.all([naverOn ? maybeSyncSmartstore(db, { background }) : null, maybeSyncCafe24(db, { background })]);
  const [d, syncState, coupangState, breakdown] = await Promise.all([
    getDashboard(db, range, range.prev, attr, store, vendor),
    naverOn ? getSmartstoreSyncState(db) : Promise.resolve(null),
    getCoupangSyncState(db), // 쿠팡은 로컬 npm run coupang:sync 로만 동기화 → 키가 없는 Vercel에서도 기록이 있으면 표시
    store === 'cafe24' || store === 'coupang' ? Promise.resolve(null) : getVendorBreakdown(db, range),
  ]);
  const coupangOn = coupangCredentials() !== null || coupangState !== null;
  // 방문·행동 데이터(세션, 퍼널, 채널 등)는 자사몰 스크립트로만 수집된다. 스마트스토어·쿠팡 보기에서는 섞이지 않게 숨긴다.
  const siteData = store === 'all' || store === 'cafe24';
  const empty = siteData && d.kpis.sessions === 0 && d.kpis.pageviews === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">홈 대시보드</h1>
        <div className="flex flex-wrap items-center gap-2">
          <StoreFilter store={store} range={range} attr={attr} vendor={vendor} />
          <VendorFilter vendor={vendor} store={store} range={range} attr={attr} />
          <PeriodFilter range={range} attr={attr} store={store} vendor={vendor} max={todayKst()} />
        </div>
      </div>
      {naverOn || coupangOn ? (
        <div className="-mt-2 flex flex-wrap justify-end gap-x-4">
          {naverOn ? <SyncStatus state={syncState} /> : null}
          {coupangOn ? <SyncStatus state={coupangState} label="쿠팡" /> : null}
        </div>
      ) : null}

      {empty && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            아직 수집된 데이터가 없습니다. 설치 코드는 <Link className="underline" href="/settings">관리자 설정</Link>에서 확인하세요.
          </CardContent>
        </Card>
      )}

      <KpiCards cur={d.kpis} prev={d.prevKpis} store={store} ssSplit={d.ssSplit} vendorMode={vendor} />
      <SalesBreakdown store={store} sales={d.sales} supplement={d.supplement} ssSplit={d.ssSplit} vendorMode={vendor} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className={siteData ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>
              일별 매출·주문 추이
              {vendor === 'exclude' ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">스마트스토어 벤더 제외</span> : null}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <TrendChart data={d.daily} store={store} />
          </CardContent>
        </Card>
        {siteData ? (
          <Card>
            <CardHeader>
              <CardTitle>
                구매 퍼널
                <Cafe24Only store={store} />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Funnel steps={d.funnel} />
            </CardContent>
          </Card>
        ) : null}
      </div>

      {siteData ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle>
                채널별 성과
                <Cafe24Only store={store} />
              </CardTitle>
              <AttrToggle attr={attr} range={range} store={store} vendor={vendor} />
            </CardHeader>
            <CardContent>
              <ChannelTable rows={d.channels} range={range} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                인앱 브라우저 비중
                <Cafe24Only store={store} />
              </CardTitle>
            </CardHeader>
            <CardContent>
              {d.inapp.length ? (
                <InappChart data={d.inapp.map((r) => ({ label: inappLabel(r.inapp), sessions: r.sessions }))} />
              ) : (
                <p className="py-4 text-center text-sm text-muted-foreground">데이터가 없습니다.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-4">
        <Card className={siteData ? 'lg:col-span-2' : 'lg:col-span-4'}>
          <CardHeader>
            <CardTitle>
              인기 상품 TOP 10
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">주문 수 기준, 상품명을 누르면 몰별로 나눠 봅니다</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ProductTable rows={d.products} store={store} />
          </CardContent>
        </Card>
        {siteData ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>
                  캠페인·추적 링크 TOP
                  <Cafe24Only store={store} />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <CampaignLists campaigns={d.campaigns} links={d.links} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  기기·지역
                  <Cafe24Only store={store} />
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DeviceRegion devices={d.devices} regions={d.regions} />
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>

      {breakdown ? (
        <Card>
          <CardHeader>
            <CardTitle>
              스마트스토어 벤더 구분 상세
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">어떤 상품이 벤더로 분류되는지 확인 (기간 필터 적용, 벤더 토글과 무관)</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <VendorBreakdownSection data={breakdown} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
