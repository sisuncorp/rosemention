'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { formatKrw, formatKst, inappLabel } from '@/lib/format';
import { EventBadge, LogDetailBody, type LogRowView } from './log-table';

const DEVICE_LABEL: Record<string, string> = { mobile: '모바일', desktop: 'PC', tablet: '태블릿' };

/** Landing path without the query string (UTM/ad params live in the event detail). */
function landingLabel(path: string | null): string {
  if (!path) return '-';
  const p = path.split(/[?#]/)[0] || '/';
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

/** Serializable session row (dates as ISO strings). */
export type SessionRowView = {
  sessionId: string;
  visitorId: string;
  startedAt: string;
  channel: string | null;
  inapp: string | null;
  landingPath: string | null;
  deviceType: string | null;
  pageviews: number;
  productViews: number;
  addToCarts: number;
  purchases: number;
  revenue: number;
};

const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));

/** Short, human-readable detail for one event. */
export function eventDetail(e: LogRowView): string {
  const p = e.props ?? {};
  switch (e.eventType) {
    case 'product_view': {
      const price = typeof p.price === 'number' || (typeof p.price === 'string' && p.price !== '') ? formatKrw(p.price as number) : null;
      return [str(p.product_name) ?? str(p.product_no), price].filter(Boolean).join(' · ');
    }
    case 'add_to_cart':
      return [str(p.product_no) ?? str(p.product_name), p.quantity != null ? `× ${p.quantity}` : null].filter(Boolean).join(' ');
    case 'begin_checkout':
      return str(p.method) ?? str(p.payment_method) ?? '';
    case 'purchase':
      return [str(p.order_id), p.revenue != null ? formatKrw(p.revenue as number) : null].filter(Boolean).join(' · ');
    case 'page_leave':
      return e.engagedMs != null ? `체류 ${Math.round(e.engagedMs / 1000)}초` : '';
    default:
      return e.path ?? '';
  }
}

function SessionEvents({ state, onSelect }: { state: 'loading' | 'error' | LogRowView[]; onSelect: (e: LogRowView) => void }) {
  if (state === 'loading') return <p className="px-3 py-3 text-xs text-muted-foreground">불러오는 중…</p>;
  if (state === 'error') return <p className="px-3 py-3 text-xs text-destructive">이벤트를 불러오지 못했습니다.</p>;
  if (state.length === 0) return <p className="px-3 py-3 text-xs text-muted-foreground">이벤트가 없습니다.</p>;
  return (
    <ol className="divide-y text-sm">
      {state.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            onClick={() => onSelect(e)}
            className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-left hover:bg-muted/50"
          >
            <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">{formatKst(e.receivedAt).slice(11)}</span>
            <EventBadge type={e.eventType} />
            {e.pageType && <span className="text-xs text-muted-foreground">{e.pageType}</span>}
            <span className="min-w-0 flex-1 truncate text-xs" title={eventDetail(e)}>{eventDetail(e)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function SessionTable({ rows }: { rows: SessionRowView[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [data, setData] = useState<Record<string, 'loading' | 'error' | LogRowView[]>>({});
  const [sel, setSel] = useState<LogRowView | null>(null);

  const load = useCallback(async (id: string) => {
    setData((d) => ({ ...d, [id]: 'loading' }));
    try {
      const res = await fetch(`/api/logs/session/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as { events: LogRowView[] };
      setData((d) => ({ ...d, [id]: json.events }));
    } catch {
      setData((d) => ({ ...d, [id]: 'error' }));
    }
  }, []);

  const toggle = (id: string) => {
    const isOpen = open.has(id);
    setOpen((s) => {
      const n = new Set(s);
      if (isOpen) n.delete(id);
      else n.add(id);
      return n;
    });
    if (!isOpen && (data[id] === undefined || data[id] === 'error')) void load(id);
  };

  if (rows.length === 0) {
    return (
      <div className="rounded-xl bg-card py-10 text-center text-sm text-muted-foreground ring-1 ring-foreground/10">
        조건에 맞는 로그가 없습니다.
      </div>
    );
  }

  return (
    <>
      <ul className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        {rows.map((r) => {
          const isOpen = open.has(r.sessionId);
          return (
            <li key={r.sessionId}>
              <div
                className="flex cursor-pointer items-center gap-3 whitespace-nowrap px-3 py-1.5 text-sm hover:bg-muted/40"
                onClick={() => toggle(r.sessionId)}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={isOpen ? '이벤트 접기' : '이벤트 펼치기'}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    toggle(r.sessionId);
                  }}
                  className="shrink-0 text-muted-foreground"
                >
                  <ChevronRight className={`size-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                </button>
                <span className="shrink-0 tabular-nums">{formatKst(r.startedAt)}</span>
                <span className="min-w-0 truncate font-medium">{r.channel ?? '-'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {r.inapp ? inappLabel(r.inapp) : '일반'} · {DEVICE_LABEL[r.deviceType ?? ''] ?? r.deviceType ?? '-'}
                </span>
                <span className="ml-auto hidden shrink-0 tabular-nums text-xs text-muted-foreground sm:inline">
                  페이지 {r.pageviews} · 조회 {r.productViews} · 장바구니 {r.addToCarts} ·{' '}
                  <span className={r.purchases > 0 ? 'font-medium text-emerald-600' : undefined}>주문 {r.purchases}</span>
                </span>
                <span className="w-20 shrink-0 text-right tabular-nums text-xs font-medium text-emerald-600 max-sm:ml-auto">
                  {r.revenue > 0 ? formatKrw(r.revenue) : ''}
                </span>
              </div>
              {isOpen && (
                <div className="border-t bg-muted/20 pl-6">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 text-xs text-muted-foreground">
                    <span className="max-w-full truncate" title={r.landingPath ?? ''}>랜딩 {landingLabel(r.landingPath)}</span>
                    <span className="sm:hidden">
                      페이지 {r.pageviews} · 조회 {r.productViews} · 장바구니 {r.addToCarts} · 주문 {r.purchases}
                    </span>
                    <Link href={`/logs/visitor/${encodeURIComponent(r.visitorId)}`} className="text-primary hover:underline">
                      이 방문자의 전체 방문 기록 →
                    </Link>
                  </div>
                  <SessionEvents state={data[r.sessionId] ?? 'loading'} onSelect={setSel} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Sheet open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>이벤트 상세</SheetTitle>
            <SheetDescription>{sel ? `${sel.eventType} · ${formatKst(sel.receivedAt)}` : ''}</SheetDescription>
          </SheetHeader>
          {sel && <LogDetailBody e={sel} />}
        </SheetContent>
      </Sheet>
    </>
  );
}
