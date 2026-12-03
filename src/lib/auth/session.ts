import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/db/client';
import { adminSessions, admins } from '@/db/schema';
import { SESSION_COOKIE, SESSION_IDLE_HOURS, SESSION_TTL_DAYS, SESSION_TOUCH_MINUTES } from '@/lib/config';
import type { Db } from '@/db/client';

export type CurrentAdmin = { id: number; username: string; name: string };

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(adminId: number): Promise<void> {
  const db = getDb();
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  // opportunistic cleanup of expired sessions
  await db.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
  await db.insert(adminSessions).values({ tokenHash: hashToken(token), adminId, expiresAt });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

/**
 * Looks up a valid session: not past its absolute expiry (7 days) and not idle > 24h.
 * Refreshes last_seen_at at most once per 10 minutes. Exported with explicit db/now for tests.
 */
export async function findSessionAdmin(db: Db, token: string, now: Date = new Date()): Promise<CurrentAdmin | null> {
  const tokenHash = hashToken(token);
  const idleCutoff = new Date(now.getTime() - SESSION_IDLE_HOURS * 3_600_000);
  const [row] = await db
    .select({ id: admins.id, username: admins.username, name: admins.name, lastSeenAt: adminSessions.lastSeenAt })
    .from(adminSessions)
    .innerJoin(admins, eq(admins.id, adminSessions.adminId))
    .where(and(eq(adminSessions.tokenHash, tokenHash), gt(adminSessions.expiresAt, now), gt(adminSessions.lastSeenAt, idleCutoff)))
    .limit(1);
  if (!row) return null;
  if (now.getTime() - row.lastSeenAt.getTime() >= SESSION_TOUCH_MINUTES * 60_000) {
    await db.update(adminSessions).set({ lastSeenAt: now }).where(eq(adminSessions.tokenHash, tokenHash));
  }
  return { id: row.id, username: row.username, name: row.name };
}

export async function getCurrentAdmin(): Promise<CurrentAdmin | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return findSessionAdmin(getDb(), token);
}

export async function requireAdmin(): Promise<CurrentAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect('/login');
  return admin;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await getDb().delete(adminSessions).where(eq(adminSessions.tokenHash, hashToken(token)));
  }
  jar.delete(SESSION_COOKIE);
}
