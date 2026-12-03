import { and, gte, lt, ne, notInArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { coupangOrderItems, type NewCoupangOrderItem, type SyncState } from '@/db/schema';
import { addDays, todayKst } from '@/lib/queries/range';
import { acquireSyncLock, errorMessage, getSyncState, updateSyncState } from '@/lib/sync/state';
import { coupangCredentials, createCoupangClient, type CoupangClient } from './client';
import { kstDay, mapOrderSheet } from './map';

export const COUPANG_SYNC_KEY = 'coupang';
export const COUPANG_STATUSES = ['ACCEPT', 'INSTRUCT', 'DEPARTURE', 'DELIVERING', 'FINAL_DELIVERY', 'NONE_TRACKING'] as const;
export const MISSING = 'MISSING';
const LOOKBACK_DAYS = 7;
const PAGE_SIZE = 50;
const MAX_PAGES = 200; // guard against a nextToken loop

type SheetPage = { data?: unknown; nextToken?: unknown };

export async function upsertCoupangItems(db: Db, rows: NewCoupangOrderItem[]): Promise<void> {
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(coupangOrderItems)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: coupangOrderItems.id,
        set: {
          orderId: ex('order_id'),
          orderedAt: ex('ordered_at'),
          paidAt: ex('paid_at'),
          status: ex('status'),
          sellerProductId: ex('seller_product_id'),
          productName: ex('product_name'),
          quantity: ex('quantity'),
          salesPrice: ex('sales_price'),
          orderPrice: ex('order_price'),
          discountPrice: ex('discount_price'),
          revenue: ex('revenue'),
          shippingPrice: ex('shipping_price'),
          canceled: ex('canceled'),
          syncedAt: ex('synced_at'),
        },
      });
  }
}

/**
 * Re-pull one whole KST day: every status, every page. Rows of that day (by ordered_at KST date) that were not seen
 * are marked 'MISSING' (orders canceled before shipping vanish from all status lists). Returns the number of items seen.
 * The API range is [day, day+1] and rows outside `day` are dropped, so it works whether `createdAtTo` is inclusive or not.
 */
export async function syncCoupangDay(db: Db, client: CoupangClient, day: string): Promise<number> {
  const path = `/v2/providers/openapi/apis/api/v4/vendors/${client.vendorId}/ordersheets`;
  const items = new Map<string, NewCoupangOrderItem>();
  for (const status of COUPANG_STATUSES) {
    let nextToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await client.get<SheetPage>(path, {
        createdAtFrom: day,
        createdAtTo: addDays(day, 1),
        status,
        maxPerPage: PAGE_SIZE,
        nextToken,
      });
      for (const sheet of Array.isArray(res.data) ? res.data : []) {
        for (const row of mapOrderSheet(sheet)) {
          if (row.orderedAt && kstDay(row.orderedAt) !== day) continue;
          items.set(row.id, row);
        }
      }
      const next = res.nextToken;
      nextToken = typeof next === 'string' && next !== '' ? next : undefined;
      if (!nextToken) break;
    }
  }
  const rows = [...items.values()];
  await upsertCoupangItems(db, rows);
  const start = new Date(`${day}T00:00:00+09:00`);
  const end = new Date(`${addDays(day, 1)}T00:00:00+09:00`);
  const inDay = and(gte(coupangOrderItems.orderedAt, start), lt(coupangOrderItems.orderedAt, end), ne(coupangOrderItems.status, MISSING));
  await db
    .update(coupangOrderItems)
    .set({ status: MISSING, syncedAt: new Date() })
    .where(rows.length ? and(inDay, notInArray(coupangOrderItems.id, [...items.keys()])) : inDay);
  return rows.length;
}

/** Re-pull an explicit KST date range (idempotent; does not move the cursor). */
export async function backfillCoupang(
  db: Db,
  client: CoupangClient,
  fromDate: string,
  toDate: string,
  onDay?: (date: string, count: number) => void,
): Promise<number> {
  let total = 0;
  for (let day = fromDate; day <= toDate; day = addDays(day, 1)) {
    const count = await syncCoupangDay(db, client, day);
    onDay?.(day, count);
    total += count;
  }
  return total;
}

export type CoupangSyncResult =
  | { status: 'skipped'; reason: 'not_configured' | 'locked' }
  | { status: 'ok'; days: number; items: number; cursor: string }
  | { status: 'error'; error: string };

export function getCoupangSyncState(db: Db): Promise<SyncState | null> {
  return getSyncState(db, COUPANG_SYNC_KEY);
}

/**
 * Incremental sync: re-pull from (cursor date - 7 days) through today KST (default start: today - 7 days).
 * The cursor is the last fully synced KST day (stored as that day's KST midnight). Never throws.
 * Local-only (the API whitelists IPs): there is no cron / dashboard hook for Coupang.
 */
export async function syncCoupang(
  db: Db,
  opts: { client?: CoupangClient; now?: () => Date; onDay?: (date: string, count: number) => void } = {},
): Promise<CoupangSyncResult> {
  const creds = opts.client ? null : coupangCredentials();
  if (!opts.client && !creds) return { status: 'skipped', reason: 'not_configured' };
  const now = opts.now ?? (() => new Date());
  const startedAt = now();
  let state: SyncState | null;
  try {
    state = await acquireSyncLock(db, COUPANG_SYNC_KEY, startedAt);
  } catch (e) {
    const error = errorMessage(e);
    console.error('[coupang] lock failed:', error);
    return { status: 'error', error };
  }
  if (!state) return { status: 'skipped', reason: 'locked' };

  const today = todayKst(startedAt);
  const first = addDays(state.cursor ? kstDay(state.cursor) : today, -LOOKBACK_DAYS);
  let days = 0;
  let items = 0;
  let cursor = state.cursor ? kstDay(state.cursor) : '';
  try {
    const client = opts.client ?? createCoupangClient(creds!);
    for (let day = first; day <= today; day = addDays(day, 1)) {
      const count = await syncCoupangDay(db, client, day);
      opts.onDay?.(day, count);
      days++;
      items += count;
      cursor = day;
      await updateSyncState(db, COUPANG_SYNC_KEY, { cursor: new Date(`${day}T00:00:00+09:00`) });
    }
    await updateSyncState(db, COUPANG_SYNC_KEY, { lastSuccessAt: now(), lastError: null, lockedUntil: null });
    return { status: 'ok', days, items, cursor };
  } catch (e) {
    const error = errorMessage(e);
    console.error('[coupang] sync failed:', error);
    await updateSyncState(db, COUPANG_SYNC_KEY, { lastError: error, lockedUntil: null }).catch(() => {});
    return { status: 'error', error };
  }
}
