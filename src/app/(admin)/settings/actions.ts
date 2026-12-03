'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db/client';
import { cookies } from 'next/headers';
import { requireAdmin, hashToken } from '@/lib/auth/session';
import { SESSION_COOKIE } from '@/lib/config';
import { changePassword, createAdmin, deleteAdmin } from '@/lib/queries/admins';
import type { Result } from '@/lib/queries/links';

export async function createAdminAction(input: { username: string; name: string; password: string }): Promise<Result> {
  await requireAdmin();
  const res = await createAdmin(getDb(), input);
  if (res.ok) revalidatePath('/settings');
  return res;
}

export async function deleteAdminAction(targetId: number): Promise<Result> {
  const me = await requireAdmin();
  const res = await deleteAdmin(getDb(), targetId, me.id);
  if (res.ok) revalidatePath('/settings');
  return res;
}

export async function changePasswordAction(input: { current: string; next: string; confirm: string }): Promise<Result> {
  const me = await requireAdmin();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return changePassword(getDb(), me.id, input, token ? hashToken(token) : undefined);
}
