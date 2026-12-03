import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type Db } from '@/db/client';
import { adminSessions, admins } from '@/db/schema';
import { PASSWORD_POLICY_MESSAGE, changePassword, createAdmin, deleteAdmin, listAdmins, passwordMeetsPolicy } from './admins';
import { verifyPassword } from '@/lib/auth/password';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const idOf = async (u: string) => (await db.select().from(admins).where(eq(admins.username, u)))[0].id;

describe('admin rules', () => {
  it('creates admins with validation and unique usernames', async () => {
    expect(await createAdmin(db, { username: 'alice', name: '앨리스', password: 'short' })).toMatchObject({ ok: false });
    expect(await createAdmin(db, { username: 'a b', name: 'x', password: 'longenough123' })).toMatchObject({ ok: false });
    expect(await createAdmin(db, { username: 'alice', name: '앨리스', password: 'longenough123' })).toEqual({ ok: true });
    expect(await createAdmin(db, { username: 'alice', name: '앨리스', password: 'longenough123' })).toEqual({
      ok: false,
      error: '이미 사용 중인 아이디입니다.',
    });
    expect(await listAdmins(db)).toHaveLength(1);
  });
  it('cannot delete self or the last admin; deletes sessions with the admin', async () => {
    await createAdmin(db, { username: 'alice', name: 'A', password: 'Password-1234' });
    const alice = await idOf('alice');
    expect(await deleteAdmin(db, alice, alice)).toMatchObject({ ok: false, error: '자기 자신은 삭제할 수 없습니다.' });
    expect(await deleteAdmin(db, alice, 999)).toMatchObject({ ok: false, error: '마지막 관리자는 삭제할 수 없습니다.' });
    await createAdmin(db, { username: 'bob', name: 'B', password: 'Password-1234' });
    const bob = await idOf('bob');
    await db.insert(adminSessions).values({ tokenHash: 't', adminId: bob, expiresAt: new Date(Date.now() + 1e6) });
    expect(await deleteAdmin(db, bob, alice)).toEqual({ ok: true });
    expect(await db.select().from(adminSessions)).toHaveLength(0);
    expect(await listAdmins(db)).toHaveLength(1);
  });
  it('changes password only with the correct current password', async () => {
    await createAdmin(db, { username: 'alice', name: 'A', password: 'Password-1234' });
    const id = await idOf('alice');
    expect(await changePassword(db, id, { current: 'wrong', next: 'newpass-12345', confirm: 'newpass-12345' })).toMatchObject({ ok: false });
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'short', confirm: 'short' })).toMatchObject({ ok: false });
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'newpass-12345', confirm: 'nope' })).toMatchObject({ ok: false });
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'newpass-12345', confirm: 'newpass-12345' })).toEqual({ ok: true });
    const [a] = await db.select().from(admins).where(eq(admins.id, id));
    expect(await verifyPassword('newpass-12345', a.passwordHash)).toBe(true);
  });
  it('password change revokes other sessions but keeps the current one', async () => {
    await createAdmin(db, { username: 'alice', name: 'A', password: 'Password-1234' });
    await createAdmin(db, { username: 'bob', name: 'B', password: 'Password-1234' });
    const id = await idOf('alice');
    const bob = await idOf('bob');
    const exp = new Date(Date.now() + 1e6);
    await db.insert(adminSessions).values([
      { tokenHash: 'cur', adminId: id, expiresAt: exp },
      { tokenHash: 'other', adminId: id, expiresAt: exp },
      { tokenHash: 'bobs', adminId: bob, expiresAt: exp },
    ]);
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'newpass-12345', confirm: 'newpass-12345' }, 'cur')).toEqual({ ok: true });
    const left = (await db.select().from(adminSessions)).map((s) => s.tokenHash).sort();
    expect(left).toEqual(['bobs', 'cur']);
  });

  it('enforces the password policy for new and changed passwords', async () => {
    const bad = (password: string) => createAdmin(db, { username: 'carol', name: 'C', password });
    expect(await bad('Short-1')).toEqual({ ok: false, error: PASSWORD_POLICY_MESSAGE }); // < 12
    expect(await bad('abcdefghijklmnop')).toEqual({ ok: false, error: PASSWORD_POLICY_MESSAGE }); // one class
    expect(await bad('1234567890123')).toEqual({ ok: false, error: PASSWORD_POLICY_MESSAGE }); // one class
    expect(await bad('xxCAROLxx-1234')).toEqual({ ok: false, error: PASSWORD_POLICY_MESSAGE }); // contains username
    expect(await bad('abcdefgh1234')).toEqual({ ok: true });
    await createAdmin(db, { username: 'dave', name: 'D', password: 'Password-1234' });
    const id = await idOf('dave');
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'my-DAVE-pass1', confirm: 'my-DAVE-pass1' })).toEqual({
      ok: false,
      error: PASSWORD_POLICY_MESSAGE,
    });
    expect(await changePassword(db, id, { current: 'Password-1234', next: 'short1', confirm: 'short1' })).toEqual({
      ok: false,
      error: PASSWORD_POLICY_MESSAGE,
    });
    expect(passwordMeetsPolicy('한글비밀번호입니다만열두자', 'eve')).toBe(false);
    expect(passwordMeetsPolicy('한글비밀번호입니다만열두자1', 'eve')).toBe(true);
  });
});
