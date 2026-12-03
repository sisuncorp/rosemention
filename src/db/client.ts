import path from 'node:path';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import { env } from '@/lib/config';
import * as schema from './schema';

/** Common database type that works for both postgres-js and PGlite drivers. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS_FOLDER = path.join(process.cwd(), 'drizzle');

type Cache = { db?: Db; ingestDb?: Db };
const g = globalThis as unknown as { __cdnDb?: Cache };
const cache: Cache = (g.__cdnDb ??= {});

let override: Db | null = null;

export function isPostgresUrl(url: string): boolean {
  return /^postgres(ql)?:\/\//.test(url);
}

function postgresDb(url: string): Db {
  // max_lifetime/connect_timeout: recycle sockets and fail fast instead of hanging until the
  // function timeout. prepare:false keeps it compatible with the Supabase transaction pooler.
  const client = postgres(url, { max: 3, idle_timeout: 10, max_lifetime: 60 * 5, connect_timeout: 10, prepare: false });
  return drizzlePostgres(client, { schema }) as unknown as Db;
}

/**
 * Main database. In production DATABASE_URL should be the Supabase *session* pooler (port 5432):
 * admin pages run several queries concurrently, and postgres-js pipelines them on one socket,
 * which stalls behind the *transaction* pooler (6543) until statement_timeout.
 */
export function getDb(): Db {
  if (override) return override;
  if (cache.db) return cache.db;
  const { databaseUrl, pgliteDir } = env();
  if (isPostgresUrl(databaseUrl)) {
    cache.db = postgresDb(databaseUrl);
  } else {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'DATABASE_URL must be a postgres:// or postgresql:// URL in production (PGlite is for local development only).',
      );
    }
    cache.db = drizzlePglite(new PGlite(pgliteDir), { schema }) as unknown as Db;
  }
  return cache.db;
}

/**
 * Database for the high-volume public /api/collect endpoint: DATABASE_INGEST_URL (Supabase
 * transaction pooler, 6543) when set, so visitor traffic doesn't use up session-pooler slots.
 * Ingest runs its queries sequentially inside one transaction, so it's safe there.
 */
export function getIngestDb(): Db {
  if (override) return override;
  const url = process.env.DATABASE_INGEST_URL ?? '';
  if (!isPostgresUrl(url)) return getDb();
  return (cache.ingestDb ??= postgresDb(url));
}

/** Make getDb() return the given db (pass null to reset). For integration tests. */
export function setDbForTests(db: Db | null): void {
  override = db;
}

/** In-memory PGlite with all migrations applied. */
export async function createTestDb(): Promise<Db> {
  const db = drizzlePglite(new PGlite(), { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db as unknown as Db;
}

/** Apply migrations to the configured database (works for both drivers). */
export async function runMigrations(): Promise<void> {
  const { databaseUrl, pgliteDir } = env();
  if (isPostgresUrl(databaseUrl)) {
    const client = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await migratePostgres(drizzlePostgres(client), { migrationsFolder: MIGRATIONS_FOLDER });
    } finally {
      await client.end();
    }
  } else {
    const pg = new PGlite(pgliteDir);
    try {
      await migratePglite(drizzlePglite(pg), { migrationsFolder: MIGRATIONS_FOLDER });
    } finally {
      await pg.close();
    }
  }
}
