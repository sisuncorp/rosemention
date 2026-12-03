import { SHOP_ALLOWED_HOSTS } from '@/lib/config';

/** True only for http(s) URLs whose host is exactly one of the shop hosts. */
export function isAllowedDestination(url: string): boolean {
  if (typeof url !== 'string') return false;
  const s = url.trim();
  if (!s || /[\s\u0000-\u001f\\]/.test(s)) return false;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  if (u.port) return false;
  return (SHOP_ALLOWED_HOSTS as readonly string[]).includes(u.hostname.toLowerCase());
}
