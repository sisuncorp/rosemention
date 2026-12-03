'use server';

import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/db/client';
import { attemptLogin } from '@/lib/auth/login';
import { createSession } from '@/lib/auth/session';
import { env } from '@/lib/config';
import { clientIp } from '@/lib/ingest/normalize';

export type LoginState = { error: string | null };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get('username') ?? '');
  const password = String(formData.get('password') ?? '');
  const ipHash = createHash('sha256')
    .update(clientIp(await headers()) + env().ipHashSecret)
    .digest('hex');
  const result = await attemptLogin(getDb(), username, password, new Date(), ipHash);
  if (!result.ok) {
    // Same message for locked and invalid to avoid username enumeration.
    return { error: '아이디 또는 비밀번호가 올바르지 않거나, 잠시 로그인이 제한되었습니다.' };
  }
  await createSession(result.adminId);
  redirect('/');
}
