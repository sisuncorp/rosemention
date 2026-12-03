import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { DEVICE_TYPES, EVENT_TYPES, NO_INAPP, PAGE_TYPES, type LogFilters } from '@/lib/queries/logs';
import { INAPP_LABELS } from '@/lib/format';

const field = 'flex min-w-0 flex-col gap-1 text-xs text-muted-foreground';
const dateCls = 'h-8 rounded-lg border bg-background px-2 text-sm text-foreground';

export function LogFilterForm({ f, channels, view }: { f: LogFilters; channels: string[]; view?: string }) {
  const channelList = f.channel && !channels.includes(f.channel) ? [f.channel, ...channels] : channels;
  return (
    <form method="GET" action="/logs" className="grid grid-cols-2 gap-3 rounded-xl bg-card p-3 ring-1 ring-foreground/10 md:grid-cols-4 xl:grid-cols-8">
      {view && <input type="hidden" name="view" value={view} />}
      <label className={field}>
        시작일
        <input type="date" name="from" defaultValue={f.from} className={dateCls} />
      </label>
      <label className={field}>
        종료일
        <input type="date" name="to" defaultValue={f.to} className={dateCls} />
      </label>
      <label className={field}>
        이벤트
        <NativeSelect name="event" defaultValue={f.eventType ?? ''}>
          <option value="">전체</option>
          {EVENT_TYPES.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </NativeSelect>
      </label>
      <label className={field}>
        채널
        <NativeSelect name="channel" defaultValue={f.channel ?? ''}>
          <option value="">전체</option>
          {channelList.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </NativeSelect>
      </label>
      <label className={field}>
        페이지 종류
        <NativeSelect name="pageType" defaultValue={f.pageType ?? ''}>
          <option value="">전체</option>
          {PAGE_TYPES.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </NativeSelect>
      </label>
      <label className={field}>
        기기
        <NativeSelect name="device" defaultValue={f.device ?? ''}>
          <option value="">전체</option>
          {DEVICE_TYPES.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </NativeSelect>
      </label>
      <label className={field}>
        인앱
        <NativeSelect name="inapp" defaultValue={f.inapp ?? ''}>
          <option value="">전체</option>
          <option value={NO_INAPP}>일반 브라우저</option>
          {Object.entries(INAPP_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </NativeSelect>
      </label>
      <label className={field}>
        검색 (URL · 방문자 ID · 주문번호)
        <input
          type="search"
          name="q"
          defaultValue={f.q ?? ''}
          placeholder="검색어"
          className="h-8 rounded-lg border bg-background px-2 text-sm text-foreground"
        />
      </label>
      <div className="col-span-2 flex items-center gap-2 md:col-span-4 xl:col-span-8">
        <Button type="submit" size="sm">조회</Button>
        <Button render={<Link href={view ? `/logs?view=${view}` : '/logs'} />} variant="ghost" size="sm" nativeButton={false}>초기화</Button>
      </div>
    </form>
  );
}
