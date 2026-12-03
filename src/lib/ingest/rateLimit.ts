/** In-memory fixed-window rate limiter (per instance; good enough for phase 1). */
export const RATE_LIMIT_PER_MIN = 120;

const buckets = new Map<string, { start: number; count: number }>();

/** Returns true when the request is allowed. */
export function checkRate(key: string, now = Date.now(), limit = RATE_LIMIT_PER_MIN): boolean {
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (now - b.start >= 60_000) buckets.delete(k);
  }
  const b = buckets.get(key);
  if (!b || now - b.start >= 60_000) {
    buckets.set(key, { start: now, count: 1 });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

export function resetRateLimit(): void {
  buckets.clear();
}
