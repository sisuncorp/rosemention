import type { SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';

/** Run raw SQL and return rows for both postgres-js (array) and PGlite ({rows}). */
export async function rows<T = Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const res = (await db.execute(query)) as unknown;
  if (Array.isArray(res)) return res as T[];
  return ((res as { rows?: T[] }).rows ?? []) as T[];
}
