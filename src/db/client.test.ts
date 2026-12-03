import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDbForTests } from './client';

afterEach(() => vi.unstubAllEnvs());

describe('getDb production guard', () => {
  it('throws in production when DATABASE_URL is not a postgres URL', () => {
    setDbForTests(null);
    (globalThis as unknown as { __cdnDb?: object }).__cdnDb = {};
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_URL', '');
    expect(() => getDb()).toThrow(/postgres/);
    vi.stubEnv('DATABASE_URL', './.pglite');
    expect(() => getDb()).toThrow(/postgres/);
  });
});
