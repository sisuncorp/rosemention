import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { cafe24Orders, type NewCafe24Order, type SyncState } from '@/db/schema';
import { addDays, todayKst } from '@/lib/queries/range';
import { acquireSyncLock, errorMessage, getSyncState, maybeSync, updateSyncState } from '@/lib/sync/state';
import { accessToken, cafe24Config, createCafe24Client, getToken, type Cafe24Client } from './client';
import { mapCafe24Order } from './map';

export const CAFE24_SYNC_KEY = 'cafe24';
const PAGE = 500;
const MAX_OFFSET = 15_000; // API limit
const REFETCH_DAYS = 3; // re-read recent days so late payments / cancellations are picked up
const CHUNK_DAYS = 30;

export async function upsertCafe24Orders(db: Db, rows: NewCafe24Order[]): Promise<void> {
  if (!rows.length) return;
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await db
    .insert(cafe24Orders)
    .values(rows)
    .onConflictDoUpdate({
      target: cafe24Orders.orderId,
      set: {
        orderDate: ex('order_date'),
        paymentDate: ex('payment_date'),
        paymentAmount: ex('payment_amount'),
        paid: ex('paid'),
        canceled: ex('canceled'),
        paymentMethods: ex('payment_methods'),
        paymentMethodNames: ex('payment_method_names'),
        easypayName: ex('easypay_name'),
        marketId: ex('market_id'),
        easypay: ex('easypay'),
        subscription: ex('subscription'),
        syncedAt: ex('synced_at'),
      },
    });
}

/** All orders with order_date in the KST days [from, to] (offset paging). */
export async function fetchCafe24Orders(client: Cafe24Client, from: string, to: string): Promise<NewCafe24Order[]> {
  const out: NewCafe24Order[] = [];
  for (let offset = 0; offset <= MAX_OFFSET; offset += PAGE) {
    const res = await client.get<{ orders?: Record<string, unknown>[] }>('/admin/orders', {
      start_date: from,
      end_date: to,
      date_type: 'order_date',
      limit: PAGE,
      offset,
    });
    const orders = res.orders ?? [];
    for (const o of orders) {
      const row = mapCafe24Order(o);
      if (row) out.push(row);
    }
    if (orders.length < PAGE) break;
  }
  return out;
}

/** Re-fetch orders for KST days [from, to] in 30-day chunks (idempotent). */
export async function backfillCafe24(
  db: Db,
  client: Cafe24Client,
  from: string,
  to: string,
  onChunk?: (from: string, to: string, n: number) => void,
): Promise<number> {
  let total = 0;
  for (let start = from; start <= to; start = addDays(start, CHUNK_DAYS)) {
    const end = addDays(start, CHUNK_DAYS - 1) < to ? addDays(start, CHUNK_DAYS - 1) : to;
    const rows = await fetchCafe24Orders(client, start, end);
    await upsertCafe24Orders(db, rows);
    onChunk?.(start, end, rows.length);
    total += rows.length;
  }
  return total;
}

export type Cafe24SyncResult =
  | { status: 'skipped'; reason: 'not_configured' | 'not_connected' | 'locked' }
  | { status: 'ok'; upserted: number }
  | { status: 'error'; error: string };

export function getCafe24SyncState(db: Db): Promise<SyncState | null> {
  return getSyncState(db, CAFE24_SYNC_KEY);
}

/**
 * Incremental sync: re-reads orders from (cursor day - 3) through today. The access-token refresh
 * happens inside the lock because Cafe24 rotates the refresh token on every refresh. Never throws.
 */
export async function syncCafe24(
  db: Db,
  opts: { client?: Cafe24Client; now?: () => Date } = {},
): Promise<Cafe24SyncResult> {
  const cfg = opts.client ? null : cafe24Config();
  if (!opts.client && !cfg) return { status: 'skipped', reason: 'not_configured' };
  const now = opts.now ?? (() => new Date());
  const startedAt = now();
  try {
    if (cfg && !(await getToken(db, cfg.mallId))) return { status: 'skipped', reason: 'not_connected' };
    const state = await acquireSyncLock(db, CAFE24_SYNC_KEY, startedAt);
    if (!state) return { status: 'skipped', reason: 'locked' };
    try {
      const client = opts.client ?? createCafe24Client(cfg!, await accessToken(db, cfg!));
      const today = todayKst(startedAt);
      const from = addDays(state.cursor ? todayKst(state.cursor) : today, -REFETCH_DAYS);
      const upserted = await backfillCafe24(db, client, from, today);
      await updateSyncState(db, CAFE24_SYNC_KEY, { cursor: startedAt, lastSuccessAt: now(), lastError: null, lockedUntil: null });
      return { status: 'ok', upserted };
    } catch (e) {
      const error = errorMessage(e);
      console.error('[cafe24] sync failed:', error);
      await updateSyncState(db, CAFE24_SYNC_KEY, { lastError: error, lockedUntil: null }).catch(() => {});
      return { status: 'error', error };
    }
  } catch (e) {
    const error = errorMessage(e);
    console.error('[cafe24] sync failed:', error);
    return { status: 'error', error };
  }
}

export async function maybeSyncCafe24(db: Db, opts: { background?: (p: Promise<unknown>) => void } = {}): Promise<void> {
  if (!cafe24Config()) return;
  await maybeSync(db, CAFE24_SYNC_KEY, () => syncCafe24(db), opts);
}
