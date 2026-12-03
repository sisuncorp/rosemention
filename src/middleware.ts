import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'rm_admin'; // keep in sync with src/lib/config.ts (middleware runs on edge)

export function middleware(req: NextRequest) {
  if (!req.cookies.get(SESSION_COOKIE)?.value) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Excludes /login, /api/collect, /api/cron/*, /r/*, /t.js, /_next/*, and any path with a file extension.
  matcher: ['/((?!login|api/collect|api/cron|r/|t\\.js|_next/|favicon\\.ico|.*\\..*).*)'],
};
