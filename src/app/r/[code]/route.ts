import { SHOP_HOME_URL } from '@/lib/config';
import { REDIRECT_HEADERS, resolveRedirect } from '@/lib/links/redirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(req: Request, ctx: { params: Promise<{ code: string }> }) {
  let location = SHOP_HOME_URL;
  try {
    const { code } = await ctx.params;
    location = await resolveRedirect(req, code);
  } catch (e) {
    console.error('[r] failed', e);
  }
  return new Response(null, { status: 302, headers: { ...REDIRECT_HEADERS, Location: location } });
}

export const GET = handle;
export const HEAD = handle;
