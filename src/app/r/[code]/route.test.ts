import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, setDbForTests, type Db } from '@/db/client';
import { linkClicks, links } from '@/db/schema';
import { SHOP_HOME_URL } from '@/lib/config';
import { GET, HEAD } from './route';

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
let db: Db;

beforeEach(async () => {
  db = await createTestDb();
  setDbForTests(db);
});

async function addLink(over: Partial<typeof links.$inferInsert> = {}) {
  const [l] = await db
    .insert(links)
    .values({
      code: 'abc123',
      name: 'n',
      destinationUrl: 'https://www.rosamansion.com/product/x/45/?a=1',
      channel: '문자메시지',
      utmSource: 'sms',
      utmMedium: 'message',
      utmCampaign: 'oct',
      utmContent: '',
      ...over,
    })
    .returning();
  return l;
}

const call = (fn: typeof GET, ua = CHROME_UA, code = 'abc123', method = 'GET') =>
  fn(new Request(`http://localhost/r/${code}`, { method, headers: { 'user-agent': ua, 'x-forwarded-for': '9.9.9.9' } }), {
    params: Promise.resolve({ code }),
  });

describe('/r/[code]', () => {
  it('redirects with utm + _lid and records the click', async () => {
    await addLink();
    const res = await call(GET);
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer-when-downgrade');
    const loc = new URL(res.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe('https://www.rosamansion.com/product/x/45/');
    expect(loc.searchParams.get('a')).toBe('1');
    expect(loc.searchParams.get('utm_source')).toBe('sms');
    expect(loc.searchParams.get('utm_campaign')).toBe('oct');
    expect(loc.searchParams.has('utm_content')).toBe(false);
    const [click] = await db.select().from(linkClicks);
    expect(loc.searchParams.get('_lid')).toBe(click.id);
    expect(click.isBot).toBe(false);
    expect(click.deviceType).toBe('desktop');
  });

  it('does not duplicate existing utm params', async () => {
    await addLink({ destinationUrl: 'https://www.rosamansion.com/?utm_source=keep' });
    const loc = new URL((await call(GET)).headers.get('location')!);
    expect(loc.searchParams.getAll('utm_source')).toEqual(['keep']);
  });

  it('bot: records is_bot click, no _lid', async () => {
    await addLink();
    const res = await call(GET, 'kakaotalk-scrap/1.0');
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location')!).searchParams.has('_lid')).toBe(false);
    const [click] = await db.select().from(linkClicks);
    expect(click.isBot).toBe(true);
  });

  it('HEAD: redirects, records nothing', async () => {
    await addLink();
    const res = await call(HEAD, CHROME_UA, 'abc123', 'HEAD');
    expect(res.status).toBe(302);
    expect((await db.select().from(linkClicks)).length).toBe(0);
    expect(new URL(res.headers.get('location')!).searchParams.has('_lid')).toBe(false);
  });

  it('missing and archived -> home', async () => {
    expect((await call(GET, CHROME_UA, 'nope')).headers.get('location')).toBe(SHOP_HOME_URL);
    await addLink({ archivedAt: new Date() });
    expect((await call(GET)).headers.get('location')).toBe(SHOP_HOME_URL);
  });

  it('disallowed destination in DB -> home, no click', async () => {
    await addLink({ destinationUrl: 'https://evil.com/x' });
    const res = await call(GET);
    expect(res.headers.get('location')).toBe(SHOP_HOME_URL);
    expect((await db.select().from(linkClicks)).length).toBe(0);
  });

  it('DB failure on lookup -> 302 home', async () => {
    setDbForTests({
      select: () => {
        throw new Error('down');
      },
    } as unknown as Db);
    const res = await call(GET);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(SHOP_HOME_URL);
  });

  it('DB failure on click insert -> 302 to destination without _lid', async () => {
    const l = await addLink();
    const real = db;
    setDbForTests(
      new Proxy(real, {
        get(t, p, r) {
          if (p === 'insert') {
            return () => {
              throw new Error('insert down');
            };
          }
          return Reflect.get(t, p, r);
        },
      }),
    );
    const res = await call(GET);
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get('location')!);
    expect(loc.pathname).toBe('/product/x/45/');
    expect(loc.searchParams.has('_lid')).toBe(false);
    expect(l.id).toBeGreaterThan(0);
  });
});
