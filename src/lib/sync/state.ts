import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { syncState, type SyncState } from '@/db/schema';

const LOCK_MS = 120_000;

export async function getSyncState(db: Db, key: string): Promise<SyncState | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return row ?? null;
}

/** Atomically take the lock for `key` (expires after LOCK_MS so a killed run never blocks forever). */
export async function acquireSyncLock(db: Db, key: string, now: Date): Promise<SyncState | null> {
  await db.insert(syncState).values({ key }).onConflictDoNothing();
  const [row] = await db
    .update(syncState)
    .set({ lockedUntil: new Date(now.getTime() + LOCK_MS), lastRunAt: now })
    .where(
      sql`${syncState.key} = ${key} and (${syncState.lockedUntil} is null or ${syncState.lockedUntil} < ${now.toISOString()}::timestamptz)`,
    )
    .returning();
  return row ?? null;
}

export async function updateSyncState(db: Db, key: string, set: Partial<Omit<SyncState, 'key'>>): Promise<void> {
  await db.update(syncState).set(set).where(eq(syncState.key, key));
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message.slice(0, 500) : 'unknown error');

/**
 * Dashboard hook: run `sync` when the last run of `key` is older than `staleMs`, waiting at most `waitMs`.
 * A run still in flight after `waitMs` is handed to `background`. Never throws.
 */
export async function maybeSync(
  db: Db,
  key: string,
  sync: (deadline: number) => Promise<unknown>,
  opts: { staleMs?: number; waitMs?: number; background?: (p: Promise<unknown>) => void } = {},
): Promise<void> {
  const staleMs = opts.staleMs ?? 10 * 60_000;
  const waitMs = opts.waitMs ?? 4_000;
  try {
    const state = await getSyncState(db, key);
    if (state?.lastRunAt && Date.now() - state.lastRunAt.getTime() < staleMs) return;
    const run = sync(Date.now() + waitMs);
    let timedOut = false;
    await Promise.race([run, new Promise<void>((r) => setTimeout(() => ((timedOut = true), r()), waitMs))]);
    if (timedOut) opts.background?.(run);
  } catch (e) {
    console.error(`[${key}] maybeSync failed:`, errorMessage(e));
  }
}
