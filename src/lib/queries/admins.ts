import { and, asc, count, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { adminSessions, admins } from '@/db/schema';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import type { Result } from './links';

export type AdminRow = { id: number; username: string; name: string; lastLoginAt: Date | null; createdAt: Date };

export async function listAdmins(db: Db): Promise<AdminRow[]> {
  return db
    .select({
      id: admins.id,
      username: admins.username,
      name: admins.name,
      lastLoginAt: admins.lastLoginAt,
      createdAt: admins.createdAt,
    })
    .from(admins)
    .orderBy(asc(admins.id));
}

export const PASSWORD_POLICY_MESSAGE =
  '비밀번호는 12자 이상, 영문·숫자·특수문자 중 2가지 이상을 섞어야 하며 아이디를 포함할 수 없습니다.';

/** >= 12 chars, at least 2 of {letters, digits, symbols}, must not contain the username (case-insensitive). */
export function passwordMeetsPolicy(password: string, username: string): boolean {
  if (password.length < 12) return false;
  const classes =
    Number(/\p{L}/u.test(password)) + Number(/\d/.test(password)) + Number(/[^\p{L}\d]/u.test(password));
  if (classes < 2) return false;
  const u = username.trim().toLowerCase();
  if (u && password.toLowerCase().includes(u)) return false;
  return true;
}

export const newAdminSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_.-]{3,32}$/, '아이디는 영문, 숫자, _ . - 3~32자로 입력해 주세요.'),
  name: z.string().trim().min(1, '이름을 입력해 주세요.').max(50, '이름은 50자 이하로 입력해 주세요.'),
  password: z.string().max(200, PASSWORD_POLICY_MESSAGE),
}).refine((v) => passwordMeetsPolicy(v.password, v.username), { message: PASSWORD_POLICY_MESSAGE, path: ['password'] });

export async function createAdmin(db: Db, input: unknown): Promise<Result> {
  const parsed = newAdminSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? '입력값을 확인해 주세요.' };
  const { username, name, password } = parsed.data;
  const [dup] = await db.select({ id: admins.id }).from(admins).where(eq(admins.username, username)).limit(1);
  if (dup) return { ok: false, error: '이미 사용 중인 아이디입니다.' };
  await db.insert(admins).values({ username, name, passwordHash: await hashPassword(password) });
  return { ok: true };
}

export async function deleteAdmin(db: Db, targetId: number, currentAdminId: number): Promise<Result> {
  if (targetId === currentAdminId) return { ok: false, error: '자기 자신은 삭제할 수 없습니다.' };
  const [{ total }] = await db.select({ total: count() }).from(admins);
  if (Number(total) <= 1) return { ok: false, error: '마지막 관리자는 삭제할 수 없습니다.' };
  const [target] = await db.select({ id: admins.id }).from(admins).where(eq(admins.id, targetId)).limit(1);
  if (!target) return { ok: false, error: '관리자를 찾을 수 없습니다.' };
  await db.delete(adminSessions).where(eq(adminSessions.adminId, targetId));
  await db.delete(admins).where(eq(admins.id, targetId));
  return { ok: true };
}

export const passwordChangeSchema = z
  .object({
    current: z.string().min(1, '현재 비밀번호를 입력해 주세요.'),
    next: z.string().max(200, PASSWORD_POLICY_MESSAGE),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { message: '새 비밀번호 확인이 일치하지 않습니다.', path: ['confirm'] });

/**
 * Changes the password and revokes the admin's other sessions.
 * `currentTokenHash` is the caller's session (kept); when omitted all sessions are removed.
 */
export async function changePassword(
  db: Db,
  adminId: number,
  input: unknown,
  currentTokenHash?: string,
): Promise<Result> {
  const parsed = passwordChangeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? '입력값을 확인해 주세요.' };
  const [a] = await db.select().from(admins).where(eq(admins.id, adminId)).limit(1);
  if (!a) return { ok: false, error: '관리자를 찾을 수 없습니다.' };
  if (!passwordMeetsPolicy(parsed.data.next, a.username)) return { ok: false, error: PASSWORD_POLICY_MESSAGE };
  if (!(await verifyPassword(parsed.data.current, a.passwordHash))) {
    return { ok: false, error: '현재 비밀번호가 올바르지 않습니다.' };
  }
  await db.update(admins).set({ passwordHash: await hashPassword(parsed.data.next) }).where(eq(admins.id, adminId));
  await db
    .delete(adminSessions)
    .where(
      currentTokenHash
        ? and(eq(adminSessions.adminId, adminId), ne(adminSessions.tokenHash, currentTokenHash))
        : eq(adminSessions.adminId, adminId),
    );
  return { ok: true };
}
