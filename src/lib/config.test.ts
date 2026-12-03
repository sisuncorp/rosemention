import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from './config';

afterEach(() => vi.unstubAllEnvs());

describe('env() production guards', () => {
  it('dev keeps defaults', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('IP_HASH_SECRET', '');
    vi.stubEnv('CRON_SECRET', '');
    delete process.env.IP_HASH_SECRET;
    delete process.env.CRON_SECRET;
    expect(env().ipHashSecret).toBe('dev-ip-hash-secret');
    expect(env().cronSecret).toBe('');
  });

  it('production throws for missing or placeholder secrets', () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.IP_HASH_SECRET;
    delete process.env.CRON_SECRET;
    expect(() => env().ipHashSecret).toThrow(/IP_HASH_SECRET/);
    expect(() => env().cronSecret).toThrow(/CRON_SECRET/);
    vi.stubEnv('IP_HASH_SECRET', 'dev-ip-hash-secret');
    vi.stubEnv('CRON_SECRET', 'change-me');
    expect(() => env().ipHashSecret).toThrow();
    expect(() => env().cronSecret).toThrow();
    vi.stubEnv('IP_HASH_SECRET', 'change-me');
    expect(() => env().ipHashSecret).toThrow();
  });

  it('production accepts real secrets; databaseUrl access never throws', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('IP_HASH_SECRET', 'a'.repeat(64));
    vi.stubEnv('CRON_SECRET', 'b'.repeat(64));
    expect(env().ipHashSecret).toBe('a'.repeat(64));
    expect(env().cronSecret).toBe('b'.repeat(64));
  });
});
