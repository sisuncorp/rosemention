import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { smartstoreProductOrders, type NewSmartstoreProductOrder, type SyncState } from '@/db/schema';
import { acquireSyncLock, errorMessage, getSyncState, maybeSync, updateSyncState } from '@/lib/sync/state';
import { createNaverClient, naverCredentials, type NaverClient } from './client';
import { mapProductOrder, type NaverProductOrderDetail } from './map';

export const SMARTSTORE_SYNC_KEY = 'smartstore';
const HOUR_MS = 3_600_000;
const WINDOW_MS = 24 * HOUR_MS; // API limit: lastChangedFrom..lastChangedTo at most 24h
const OVERLAP_MS = 5 * 60_000;
const QUERY_CHUNK = 300;

/** Naver expects ISO-8601 with an offset; send KST like the API's own responses. */
export function toKstIso(d: Date): string {
  return `${new Date(d.getTime() + 9 * HOUR_MS).toISOString().slice(0, 23)}+09:00`;
}

type StatusRow = { productOrderId: string; lastChangedDate?: string };
type StatusPage = { data?: { lastChangeStatuses?: StatusRow[]; more?: { moreFrom: string; moreSequence: string } | null } };
type QueryPage = { data?: NaverProductOrderDetail[] };
type RangePage = { data?: { contents?: Array<{ content?: NaverProductOrderDetail }>; pagination?: { hasNext?: boolean } } };

export async function upsertProductOrders(db: Db, rows: NewSmartstoreProductOrder[]): Promise<void> {
  if (!rows.length) return;
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await db
    .insert(smartstoreProductOrders)
    .values(rows)
    .onConflictDoUpdate({
      target: smartstoreProductOrders.productOrderId,
      set: {
        orderId: ex('order_id'),
        paymentDate: ex('payment_date'),
        orderDate: ex('order_date'),
        status: ex('status'),
        claimType: ex('claim_type'),
        claimStatus: ex('claim_status'),
        productId: ex('product_id'),
        productName: ex('product_name'),
        productClass: ex('product_class'),
        quantity: ex('quantity'),
        paymentAmount: ex('payment_amount'),
        deliveryFee: ex('delivery_fee'),
        packageNumber: ex('package_number'),
        remainPaymentAmount: ex('remain_payment_amount'),
        inflowPath: ex('inflow_path'),
        lastChangedAt: sql`coalesce(excluded.last_changed_at, ${smartstoreProductOrders.lastChangedAt})`,
        syncedAt: ex('synced_at'),
      },
    });
}

/** Product order ids whose status changed within [from, to] (follows `more` paging). */
async function changedIds(client: NaverClient, from: Date, to: Date): Promise<Map<string, Date | null>> {
  const out = new Map<string, Date | null>();
  let params: Record<string, string> = { lastChangedFrom: toKstIso(from), lastChangedTo: toKstIso(to) };
  for (;;) {
    const page = await client.get<StatusPage>('/v1/pay-order/seller/product-orders/last-changed-statuses', params);
    for (const s of page.data?.lastChangeStatuses ?? []) {
      out.set(s.productOrderId, s.lastChangedDate ? new Date(s.lastChangedDate) : null);
    }
    const more = page.data?.more;
    if (!more?.moreFrom) return out;
    params = { lastChangedFrom: more.moreFrom, lastChangedTo: toKstIso(to), moreSequence: more.moreSequence };
  }
}

async function fetchDetails(client: NaverClient, ids: Map<string, Date | null>): Promise<NewSmartstoreProductOrder[]> {
  const all = [...ids.keys()];
  const out: NewSmartstoreProductOrder[] = [];
  for (let i = 0; i < all.length; i += QUERY_CHUNK) {
    const page = await client.post<QueryPage>('/v1/pay-order/seller/product-orders/query', {
      productOrderIds: all.slice(i, i + QUERY_CHUNK),
    });
    for (const d of page.data ?? []) {
      const id = typeof d.productOrder?.productOrderId === 'string' ? d.productOrder.productOrderId : '';
      const row = mapProductOrder(d, ids.get(id));
      if (row) out.push(row);
    }
  }
  return out;
}

export type SyncResult =
  | { status: 'skipped'; reason: 'not_configured' | 'locked' }
  | { status: 'ok'; upserted: number; cursor: Date; complete: boolean }
  | { status: 'error'; error: string };

export function getSmartstoreSyncState(db: Db): Promise<SyncState | null> {
  return getSyncState(db, SMARTSTORE_SYNC_KEY);
}

/**
 * Incremental sync from the stored cursor. The cursor advances after each completed 24h window,
 * so a run stopped by `deadline` (or killed) resumes where it left off. Never throws.
 */
export async function syncSmartstore(
  db: Db,
  opts: { client?: NaverClient; now?: () => Date; deadline?: number } = {},
): Promise<SyncResult> {
  const creds = opts.client ? null : naverCredentials();
  if (!opts.client && !creds) return { status: 'skipped', reason: 'not_configured' };
  const now = opts.now ?? (() => new Date());
  const startedAt = now();
  let state: SyncState | null;
  try {
    state = await acquireSyncLock(db, SMARTSTORE_SYNC_KEY, startedAt);
  } catch (e) {
    const error = errorMessage(e);
    console.error('[smartstore] lock failed:', error);
    return { status: 'error', error };
  }
  if (!state) return { status: 'skipped', reason: 'locked' };

  let cursor = state.cursor ?? new Date(startedAt.getTime() - WINDOW_MS);
  let upserted = 0;
  try {
    const client = opts.client ?? createNaverClient(creds!);
    let from = new Date(cursor.getTime() - OVERLAP_MS);
    let complete = true;
    while (from < startedAt) {
      if (opts.deadline !== undefined && Date.now() >= opts.deadline) {
        complete = false;
        break;
      }
      const to = new Date(Math.min(from.getTime() + WINDOW_MS, startedAt.getTime()));
      const rows = await fetchDetails(client, await changedIds(client, from, to));
      await upsertProductOrders(db, rows);
      upserted += rows.length;
      cursor = to;
      await updateSyncState(db, SMARTSTORE_SYNC_KEY, { cursor });
      from = to;
    }
    await updateSyncState(db, SMARTSTORE_SYNC_KEY, { lastSuccessAt: now(), lastError: null, lockedUntil: null });
    return { status: 'ok', upserted, cursor, complete };
  } catch (e) {
    const error = errorMessage(e);
    console.error('[smartstore] sync failed:', error);
    await updateSyncState(db, SMARTSTORE_SYNC_KEY, { lastError: error, lockedUntil: null }).catch(() => {});
    return { status: 'error', error };
  }
}

/** Re-fetch every product order paid on the given KST days (idempotent; does not move the cursor). */
export async function backfillSmartstore(
  db: Db,
  client: NaverClient,
  fromDate: string,
  toDate: string,
  onDay?: (date: string, count: number) => void,
): Promise<number> {
  let total = 0;
  for (let day = fromDate; day <= toDate; ) {
    const start = new Date(`${day}T00:00:00+09:00`);
    const end = new Date(start.getTime() + WINDOW_MS);
    let count = 0;
    for (let page = 1; ; page++) {
      const res = await client.get<RangePage>('/v1/pay-order/seller/product-orders', {
        from: toKstIso(start),
        to: toKstIso(new Date(end.getTime() - 1)),
        rangeType: 'PAYED_DATETIME',
        pageSize: QUERY_CHUNK,
        page,
      });
      const rows = (res.data?.contents ?? [])
        .map((c) => (c.content ? mapProductOrder(c.content) : null))
        .filter((r): r is NewSmartstoreProductOrder => r !== null);
      await upsertProductOrders(db, rows);
      count += rows.length;
      if (!res.data?.pagination?.hasNext) break;
    }
    onDay?.(day, count);
    total += count;
    day = new Date(end.getTime() + 9 * HOUR_MS).toISOString().slice(0, 10);
  }
  return total;
}

/** Dashboard hook: sync when stale (see maybeSync). */
export async function maybeSyncSmartstore(db: Db, opts: { background?: (p: Promise<unknown>) => void } = {}): Promise<void> {
  if (!naverCredentials()) return;
  await maybeSync(db, SMARTSTORE_SYNC_KEY, (deadline) => syncSmartstore(db, { deadline }), opts);
}
