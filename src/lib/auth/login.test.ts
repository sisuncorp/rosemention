import { beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type Db } from '@/db/client';
import { admins, loginFailures } from '@/db/schema';
import { attemptLogin } from './login';
import { hashPassword, verifyPassword } from './password';

let db: Db;
const T0 = new Date('2026-10-14T00:00:00Z');
const min = (n: number) => new Date(T0.getTime() + n * 60_000);

async function mk(username: string) {
  const [a] = await db
    .insert(admins)
    .values({ username, name: username, passwordHash: await hashPassword('correct-pw') })
    .returning();
  return a;
}
const IP_A = 'ip-a';
const IP_B = 'ip-b';
const fails = async (u: string, ip: string) =>
  (await db.select().from(loginFailures).where(and(eq(loginFailures.username, u), eq(loginFailures.ipHash, ip))))[0];
const row = async (id: number) => (await db.select().from(admins).where(eq(admins.id, id)))[0];

beforeAll(async () => {
  db = await createTestDb();
});

describe('password', () => {
  it('hashes and verifies', async () => {
    const h = await hashPassword('abc12345');
    expect(h).not.toContain('abc12345');
    expect(await verifyPassword('abc12345', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('attemptLogin', () => {
  it('succeeds and records last_login_at', async () => {
    const a = await mk('ok');
    const r = await attemptLogin(db, 'ok', 'correct-pw', T0, IP_A);
    expect(r).toEqual({ ok: true, adminId: a.id });
    expect((await row(a.id)).lastLoginAt).toEqual(T0);
  });

  it('unknown user is invalid', async () => {
    expect(await attemptLogin(db, 'nobody', 'x', T0, IP_A)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('5 failures lock for 10 minutes, even with the right password', async () => {
    const a = await mk('lock');
    for (let i = 0; i < 4; i++) {
      expect(await attemptLogin(db, 'lock', 'bad', min(i), IP_A)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(await attemptLogin(db, 'lock', 'bad', min(4), IP_A)).toEqual({ ok: false, reason: 'locked' });
    expect((await fails('lock', IP_A)).lockedUntil).toEqual(min(14));
    expect(await attemptLogin(db, 'lock', 'correct-pw', min(10), IP_A)).toEqual({ ok: false, reason: 'locked' });
    // after the lock expires, login works and counters reset
    expect(await attemptLogin(db, 'lock', 'correct-pw', min(15), IP_A)).toEqual({ ok: true, adminId: a.id });
    expect(await fails('lock', IP_A)).toBeUndefined();
    expect((await row(a.id)).failedLoginCount).toBe(0);
  });

  it('success resets the failure counter', async () => {
    const a = await mk('reset');
    for (let i = 0; i < 3; i++) await attemptLogin(db, 'reset', 'bad', min(i), IP_A);
    expect((await fails('reset', IP_A)).failedCount).toBe(3);
    await attemptLogin(db, 'reset', 'correct-pw', min(4), IP_A);
    expect(await fails('reset', IP_A)).toBeUndefined();
    for (let i = 0; i < 4; i++) await attemptLogin(db, 'reset', 'bad', min(5 + i), IP_A);
    expect(await attemptLogin(db, 'reset', 'correct-pw', min(10), IP_A)).toEqual({ ok: true, adminId: a.id });
  });

  it('after an expired lock a fresh failure counts as 1, not 5', async () => {
    const a = await mk('expired');
    for (let i = 0; i < 5; i++) await attemptLogin(db, 'expired', 'bad', min(i), IP_A);
    expect(await attemptLogin(db, 'expired', 'bad', min(30), IP_A)).toEqual({ ok: false, reason: 'invalid' });
    expect((await fails('expired', IP_A)).failedCount).toBe(1);
  });

  it('8 concurrent wrong attempts end with the account locked and all failures counted', async () => {
    const a = await mk('race');
    const results = await Promise.all(Array.from({ length: 8 }, () => attemptLogin(db, 'race', 'bad', T0, IP_A)));
    expect(results.some((r) => !r.ok && r.reason === 'locked')).toBe(true);
    const r = await fails('race', IP_A);
    expect(r.failedCount).toBe(8);
    expect(r.lockedUntil).not.toBeNull();
    expect(await attemptLogin(db, 'race', 'correct-pw', T0, IP_A)).toEqual({ ok: false, reason: 'locked' });
  });

  it('a lock on one IP does not lock the same account from another IP', async () => {
    const a = await mk('perip');
    for (let i = 0; i < 5; i++) await attemptLogin(db, 'perip', 'bad', min(i), IP_A);
    expect(await attemptLogin(db, 'perip', 'correct-pw', min(5), IP_A)).toEqual({ ok: false, reason: 'locked' });
    expect(await attemptLogin(db, 'perip', 'bad', min(5), IP_B)).toEqual({ ok: false, reason: 'invalid' });
    expect(await attemptLogin(db, 'perip', 'correct-pw', min(6), IP_B)).toEqual({ ok: true, adminId: a.id });
    // IP A stays locked
    expect(await attemptLogin(db, 'perip', 'correct-pw', min(7), IP_A)).toEqual({ ok: false, reason: 'locked' });
  });

  it('concurrent failures from one IP lock only that IP', async () => {
    await mk('race2');
    const results = await Promise.all(Array.from({ length: 8 }, () => attemptLogin(db, 'race2', 'bad', T0, IP_A)));
    expect(results.some((r) => !r.ok && r.reason === 'locked')).toBe(true);
    expect((await fails('race2', IP_A)).failedCount).toBe(8);
    expect((await attemptLogin(db, 'race2', 'correct-pw', T0, IP_B)).ok).toBe(true);
  });

  it('soft cap: >= 50 failures across IPs in the last hour delays attempts by ~1s, without locking', async () => {
    const a = await mk('soft');
    await db.insert(loginFailures).values([
      { username: 'soft', ipHash: 'x1', failedCount: 30, updatedAt: min(-10) },
      { username: 'soft', ipHash: 'x2', failedCount: 20, updatedAt: min(-5) },
    ]);
    const t = Date.now();
    expect(await attemptLogin(db, 'soft', 'correct-pw', T0, IP_B)).toEqual({ ok: true, adminId: a.id });
    expect(Date.now() - t).toBeGreaterThanOrEqual(900);
  });

  it('no soft-cap delay below 50 failures or when failures are older than an hour', async () => {
    await mk('nosoft');
    await db.insert(loginFailures).values([
      { username: 'nosoft', ipHash: 'x1', failedCount: 49, updatedAt: min(-10) },
      { username: 'nosoft', ipHash: 'x2', failedCount: 100, updatedAt: min(-90) },
    ]);
    const t = Date.now();
    expect((await attemptLogin(db, 'nosoft', 'correct-pw', T0, IP_B)).ok).toBe(true);
    expect(Date.now() - t).toBeLessThan(900);
  });
});
