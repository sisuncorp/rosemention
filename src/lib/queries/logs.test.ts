import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type Db } from '@/db/client';
import { csvCell, csvRow } from './csv';
import { listLogs, parseLogFilters, streamLogsCsv, getFilterOptions, getVisitorTimeline } from './logs';
import { NOW, seedFixture } from './test-fixture';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixture(db);
});

const f = (sp: Record<string, string>) => parseLogFilters({ from: '2026-10-12', to: '2026-10-14', ...sp }, NOW);

describe('logs filters', () => {
  it('defaults to today and drops invalid values', () => {
    expect(parseLogFilters({}, NOW)).toMatchObject({ from: '2026-10-14', to: '2026-10-14' });
    expect(parseLogFilters({ event: 'nope', device: 'x' }, NOW).eventType).toBeUndefined();
  });
  it('filters by event, channel, inapp, device, page type', async () => {
    expect((await listLogs(db, f({ event: 'purchase' }))).rows).toHaveLength(3);
    expect((await listLogs(db, f({ channel: 'Direct' }))).rows).toHaveLength(5);
    expect((await listLogs(db, f({ inapp: 'Instagram' }))).rows).toHaveLength(2);
    expect((await listLogs(db, f({ inapp: '__none__' }))).rows).toHaveLength(15 - 2 + 0);
    expect((await listLogs(db, f({ device: 'desktop' }))).rows).toHaveLength(2);
    expect((await listLogs(db, f({ pageType: 'main' }))).rows).toHaveLength(2);
  });
  it('respects the KST date range', async () => {
    expect((await listLogs(db, f({ from: '2026-10-14', to: '2026-10-14' }))).rows).toHaveLength(7);
  });
  it('searches by order_id, visitor id and url', async () => {
    const byOrder = await listLogs(db, f({ q: 'A2' }));
    expect(byOrder.rows.map((r) => r.eventType)).toEqual(['purchase']);
    expect((await listLogs(db, f({ q: 'v2' }))).rows).toHaveLength(2);
    expect((await listLogs(db, f({ q: '/product/45' }))).rows).toHaveLength(5);
    expect((await listLogs(db, f({ q: '100%' }))).rows).toHaveLength(0);
  });
  it('paginates with a keyset cursor, newest first', async () => {
    const p1 = await listLogs(db, f({}), { limit: 6 });
    expect(p1.rows).toHaveLength(6);
    expect(p1.nextCursor).toBe(p1.rows[5].id);
    const p2 = await listLogs(db, f({}), { limit: 6, cursor: p1.nextCursor });
    const p3 = await listLogs(db, f({}), { limit: 6, cursor: p2.nextCursor });
    const ids = [...p1.rows, ...p2.rows, ...p3.rows].map((r) => r.id);
    expect(ids).toHaveLength(15);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(p3.nextCursor).toBeNull();
  });
  it('lists channel options and visitor timelines', async () => {
    expect((await getFilterOptions(db)).channels).toEqual(['Direct', 'Instagram(인앱)', 'Naver 검색']);
    const t = await getVisitorTimeline(db, 'v1');
    expect(t.sessions).toHaveLength(2);
    expect(t.events).toHaveLength(10);
  });
});

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
  it('neutralizes formula injection', () => {
    for (const s of ['=1+1', '+1', '-1', '@SUM(A1)']) expect(csvCell(s)).toBe(`'${s}`);
    expect(csvCell(-5)).toBe('-5');
    expect(csvRow(['a', 1])).toBe('a,1\r\n');
  });
  it('streams with BOM, header and rows', async () => {
    const chunks: string[] = [];
    for await (const c of streamLogsCsv(db, f({}), 100, 4)) chunks.push(c);
    const out = chunks.join('');
    expect(out.startsWith('﻿id,')).toBe(true);
    expect(out.trim().split('\r\n')).toHaveLength(16);
    const limited: string[] = [];
    for await (const c of streamLogsCsv(db, f({}), 5, 2)) limited.push(c);
    expect(limited.join('').trim().split('\r\n')).toHaveLength(6);
  });
});
