import { and, eq, gt, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { admins, loginFailures } from '@/db/schema';
import {
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILURES,
  LOGIN_SOFT_CAP_DELAY_MS,
  LOGIN_SOFT_CAP_FAILURES,
} from '@/lib/config';
import { hashPassword, verifyPassword } from './password';

export type LoginResult =
  | { ok: true; adminId: number }
  | { ok: false; reason: 'invalid' | 'locked' };

// Used to equalize timing for unknown usernames.
let dummyHash: Promise<string> | null = null;

/**
 * 5 consecutive failures lock the (account, client IP) pair for 10 minutes, so a remote attacker
 * cannot lock the real admin out from another IP. A success clears that pair's counter and
 * records last_login_at. Soft cap: if the account saw >= 50 failures across all IPs within the
 * last hour, every attempt is delayed by 1 second (no lock).
 */
export async function attemptLogin(
  db: Db,
  username: string,
  password: string,
  now: Date = new Date(),
  ipHash: string = 'unknown',
): Promise<LoginResult> {
  const name = (username ?? '').trim();
  const [admin] = await db.select().from(admins).where(eq(admins.username, name)).limit(1);

  if (!admin) {
    dummyHash ??= hashPassword('dummy-password-for-timing');
    await verifyPassword(password ?? '', await dummyHash);
    return { ok: false, reason: 'invalid' };
  }

  const pair = and(eq(loginFailures.username, name), eq(loginFailures.ipHash, ipHash));
  const [fail] = await db.select().from(loginFailures).where(pair).limit(1);
  if (fail?.lockedUntil && fail.lockedUntil.getTime() > now.getTime()) {
    return { ok: false, reason: 'locked' };
  }

  const [{ recent }] = await db
    .select({ recent: sql<number>`coalesce(sum(${loginFailures.failedCount}), 0)::int` })
    .from(loginFailures)
    .where(and(eq(loginFailures.username, name), gt(loginFailures.updatedAt, new Date(now.getTime() - 3_600_000))));
  if (recent >= LOGIN_SOFT_CAP_FAILURES) await new Promise((r) => setTimeout(r, LOGIN_SOFT_CAP_DELAY_MS));

  const good = await verifyPassword(password ?? '', admin.passwordHash);
  if (good) {
    await db.delete(loginFailures).where(pair);
    await db
      .update(admins)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
      .where(eq(admins.id, admin.id));
    return { ok: true, adminId: admin.id };
  }

  // Atomic failure counting: one UPSERT ... RETURNING (concurrent guesses cannot overwrite each
  // other's increments). An expired lock restarts the count at 1; the lock is set in the same statement.
  const lockUntil = new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60_000);
  // Raw sql`` params bypass column mapping: postgres-js (prepare: false) cannot serialize a Date there, so pass ISO strings.
  const expired = sql`(${loginFailures.lockedUntil} is not null and ${loginFailures.lockedUntil} <= ${now.toISOString()}::timestamptz)`;
  const nextCount = sql`(case when ${expired} then 1 else ${loginFailures.failedCount} + 1 end)`;
  const [upd] = await db
    .insert(loginFailures)
    .values({ username: name, ipHash, failedCount: 1, lockedUntil: LOGIN_MAX_FAILURES <= 1 ? lockUntil : null, updatedAt: now })
    .onConflictDoUpdate({
      target: [loginFailures.username, loginFailures.ipHash],
      set: {
        failedCount: nextCount,
        lockedUntil: sql`(case when ${nextCount} >= ${LOGIN_MAX_FAILURES} then ${lockUntil.toISOString()}::timestamptz when ${expired} then null else ${loginFailures.lockedUntil} end)`,
        updatedAt: now,
      },
    })
    .returning({ failed: loginFailures.failedCount });
  if (upd && upd.failed >= LOGIN_MAX_FAILURES) return { ok: false, reason: 'locked' };
  return { ok: false, reason: 'invalid' };
}
