let on = false;

export function initDebug(href: string): void {
  try {
    on = /[?&]cdn_debug=1(?:&|#|$)/.test(href);
  } catch {
    on = false;
  }
}

export function dlog(a: unknown, b?: unknown): void {
  if (!on) return;
  try {
    console.log('[cdn]', a, b);
  } catch {
    /* ignore */
  }
}
