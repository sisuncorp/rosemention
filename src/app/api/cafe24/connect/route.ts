import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { getCurrentAdmin } from '@/lib/auth/session';
import { CAFE24_STATE_COOKIE, authorizeUrl, cafe24Config } from '@/lib/cafe24/client';
import { env } from '@/lib/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Start Cafe24 OAuth: remember a random state in a short-lived cookie and redirect to the consent screen. */
export async function GET() {
  if (!(await getCurrentAdmin())) return Response.redirect(`${env().appOrigin}/login`, 302);
  const cfg = cafe24Config();
  if (!cfg) return Response.redirect(`${env().appOrigin}/settings?cafe24=not_configured`, 302);
  const state = randomBytes(16).toString('hex');
  (await cookies()).set(CAFE24_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/cafe24',
    maxAge: 600,
  });
  return Response.redirect(authorizeUrl(cfg, state), 302);
}
