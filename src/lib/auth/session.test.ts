import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type Db } from '@/db/client';
import { adminSessions, admins } from '@/db/schema';
import { findSessionAdmin, hashToken } from './session';

let db: Db;
let adminId: number;
const T0 = new Date('2026-10-14T00:00:00Z');
const hours = (n: number) => new Date(T0.getTime() + n * 3_600_000);
const min = (n: number) => new Date(T0.getTime() + n * 60_000);
const lastSeen = async (token: string) =>
  (await db.select().from(adminSessions).where(eq(adminSessions.tokenHash, hashToken(token))))[0].lastSeenAt;

async function mkSession(token: string, over: { expiresAt?: Date; lastSeenAt?: Date } = {}) {
  await db.insert(adminSessions).values({
    tokenHash: hashToken(token),
    adminId,
    expiresAt: over.expiresAt ?? hours(24 * 7),
    lastSeenAt: over.lastSeenAt ?? T0,
  });
}

beforeAll(async () => {
  db = await createTestDb();
  [{ id: adminId }] = await db.insert(admins).values({ username: 's', name: 's', passwordHash: 'x' }).returning();
});

describe('findSessionAdmin', () => {
  it('accepts an active session', async () => {
    await mkSession('active');
    expect(await findSessionAdmin(db, 'active', min(5))).toMatchObject({ id: adminId, username: 's' });
  });

  it('rejects a session idle for more than 24h, accepts just under 24h', async () => {
    await mkSession('idle');
    expect(await findSessionAdmin(db, 'idle', hours(23.9))).not.toBeNull();
    await mkSession('idle2');
    expect(await findSessionAdmin(db, 'idle2', hours(24.1))).toBeNull();
  });

  it('rejects after the absolute 7-day expiry even if recently active', async () => {
    await mkSession('abs', { expiresAt: hours(24 * 7), lastSeenAt: hours(24 * 7 - 1) });
    expect(await findSessionAdmin(db, 'abs', hours(24 * 7 - 0.5))).not.toBeNull();
    expect(await findSessionAdmin(db, 'abs', hours(24 * 7 + 0.1))).toBeNull();
  });

  it('updates last_seen_at at most once per 10 minutes', async () => {
    await mkSession('touch');
    await findSessionAdmin(db, 'touch', min(9));
    expect(await lastSeen('touch')).toEqual(T0);
    await findSessionAdmin(db, 'touch', min(11));
    expect(await lastSeen('touch')).toEqual(min(11));
    await findSessionAdmin(db, 'touch', min(15));
    expect(await lastSeen('touch')).toEqual(min(11));
  });

  it('keeps a continuously used session alive beyond 24h (until the absolute limit)', async () => {
    await mkSession('keep');
    for (let h = 10; h <= 60; h += 10) expect(await findSessionAdmin(db, 'keep', hours(h))).not.toBeNull();
  });

  it('unknown token -> null', async () => {
    expect(await findSessionAdmin(db, 'nope', T0)).toBeNull();
  });
});
