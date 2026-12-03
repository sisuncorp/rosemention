export { SHOP_ALLOWED_HOSTS, SHOP_HOME_URL } from './brand';
export const SESSION_COOKIE = 'rm_admin';
export const RAW_RETENTION_DAYS = 90;
export const TIMEZONE = 'Asia/Seoul';
export const SESSION_TTL_DAYS = 7;
/** Sessions idle longer than this are invalid; last_seen_at is refreshed at most every SESSION_TOUCH_MINUTES. */
export const SESSION_IDLE_HOURS = 24;
export const SESSION_TOUCH_MINUTES = 10;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 10;
/** Per-account soft cap: this many failures (all IPs, last hour) adds a delay per attempt, no lock. */
export const LOGIN_SOFT_CAP_FAILURES = 50;
export const LOGIN_SOFT_CAP_DELAY_MS = 1000;

/** Env is read lazily so tests and scripts can set it before use. */
const DEV_IP_HASH_SECRET = 'dev-ip-hash-secret';
const PLACEHOLDER_CRON_SECRET = 'change-me';

function requireSecret(name: string, value: string | undefined, forbidden: string[]): string {
  if (!value || forbidden.includes(value)) {
    throw new Error(`${name} must be set to a strong random value in production (openssl rand -hex 32).`);
  }
  return value;
}

/** CRON_SECRET / IP_HASH_SECRET are getters: in production they throw on access when unset or a placeholder. */
export function env() {
  const prod = process.env.NODE_ENV === 'production';
  return {
    databaseUrl: process.env.DATABASE_URL ?? '',
    pgliteDir: process.env.PGLITE_DIR ?? './.pglite',
    get cronSecret(): string {
      const v = process.env.CRON_SECRET;
      return prod ? requireSecret('CRON_SECRET', v, [PLACEHOLDER_CRON_SECRET]) : (v ?? '');
    },
    get ipHashSecret(): string {
      const v = process.env.IP_HASH_SECRET;
      return prod ? requireSecret('IP_HASH_SECRET', v, [DEV_IP_HASH_SECRET, PLACEHOLDER_CRON_SECRET]) : (v ?? DEV_IP_HASH_SECRET);
    },
    appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:3000',
  };
}
