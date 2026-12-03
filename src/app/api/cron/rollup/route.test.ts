import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, setDbForTests } from '@/db/client';
import { GET } from './route';

beforeEach(async () => {
  setDbForTests(await createTestDb());
  process.env.CRON_SECRET = 'sekret';
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

const call = (auth?: string) =>
  GET(new Request('http://localhost/api/cron/rollup', { headers: auth ? { authorization: auth } : {} }));

describe('cron rollup route', () => {
  it('requires bearer secret', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await call('Bearer ')).status).toBe(401);
  });
  it('runs with the right secret', async () => {
    const res = await call('Bearer sekret');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});
