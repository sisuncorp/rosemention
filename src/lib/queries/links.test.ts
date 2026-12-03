import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { linkClicks, sessions } from '@/db/schema';
import { createLink, listLinks, setLinkArchived, updateLink, DEST_ERROR } from './links';
import { buildFinalUrl, generateCode, shortUrl, suggestUtm } from './link-presets';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

const base = { name: '인스타 9월', destinationUrl: 'https://www.rosamansion.com/product/45', channel: 'Instagram' };

describe('link validation', () => {
  it('rejects non-shop destinations', async () => {
    for (const d of ['https://evil.com/x', 'javascript:alert(1)', 'https://rosamansion.com.evil.com/']) {
      expect(await createLink(db, { ...base, destinationUrl: d }, null)).toEqual({ ok: false, error: DEST_ERROR });
    }
  });
  it('requires name and validates custom code', async () => {
    expect(await createLink(db, { ...base, name: ' ' }, null)).toMatchObject({ ok: false });
    expect(await createLink(db, { ...base, code: 'a b' }, null)).toMatchObject({ ok: false });
    expect(await createLink(db, { ...base, code: 'ab' }, null)).toMatchObject({ ok: false });
  });
  it('generates unambiguous 7-char codes and enforces unique custom codes', async () => {
    expect(generateCode()).toMatch(/^[a-hj-km-np-z2-9]{7}$/);
    const a = await createLink(db, { ...base, code: 'spring-1' }, null);
    expect(a.ok && a.link.code).toBe('spring-1');
    expect(await createLink(db, { ...base, code: 'spring-1' }, null)).toEqual({ ok: false, error: '이미 사용 중인 코드입니다.' });
    const auto = await createLink(db, base, null);
    expect(auto.ok && auto.link.code).toHaveLength(7);
  });
  it('suggests UTM and builds final url', () => {
    expect(suggestUtm('카카오톡')).toEqual({ source: 'kakao', medium: 'messenger' });
    expect(suggestUtm('기타')).toEqual({ source: '', medium: '' });
    expect(buildFinalUrl({ destinationUrl: base.destinationUrl, utmSource: 'instagram', utmMedium: 'social', utmCampaign: 'sep' })).toBe(
      'https://www.rosamansion.com/product/45?utm_source=instagram&utm_medium=social&utm_campaign=sep',
    );
    expect(shortUrl('https://x.app/', 'abc')).toBe('https://x.app/r/abc');
  });
});

describe('link stats and archive', () => {
  it('excludes bot clicks; orders and revenue via sessions', async () => {
    const r = await createLink(db, { ...base, name: '통계용', code: 'stats01' }, null);
    if (!r.ok) throw new Error('create failed');
    const id = r.link.id;
    const [c1] = await db.insert(linkClicks).values({ linkId: id }).returning();
    await db.insert(linkClicks).values([{ linkId: id }, { linkId: id, isBot: true }, { linkId: id, isBot: true }]);
    await db.insert(sessions).values([
      { sessionId: 'x1', visitorId: 'vx', linkClickId: c1.id, hasPurchase: true, revenue: '12000' },
      { sessionId: 'x2', visitorId: 'vy', linkClickId: c1.id, hasPurchase: false, revenue: '0' },
    ]);
    const list = await listLinks(db);
    const row = list.find((l) => l.id === id)!;
    expect(row).toMatchObject({ clicks: 2, orders: 1, revenue: 12000 });
  });
  it('updates (code immutable), archives and unarchives', async () => {
    const r = await createLink(db, { ...base, code: 'arch001' }, null);
    if (!r.ok) throw new Error('x');
    const u = await updateLink(db, r.link.id, { ...base, name: '수정됨', code: 'hacked' });
    expect(u.ok && u.link).toMatchObject({ name: '수정됨', code: 'arch001' });
    expect(await updateLink(db, r.link.id, { ...base, destinationUrl: 'https://x.com' })).toMatchObject({ ok: false });
    await setLinkArchived(db, r.link.id, true);
    expect((await listLinks(db)).some((l) => l.id === r.link.id)).toBe(false);
    expect((await listLinks(db, { archived: true })).some((l) => l.id === r.link.id)).toBe(true);
    await setLinkArchived(db, r.link.id, false);
    expect((await listLinks(db)).some((l) => l.id === r.link.id)).toBe(true);
  });
});
