import { describe, expect, it } from 'vitest';
import { decodeCsvBytes } from './display-csv-decode';
import { parseCsv, parseDisplayCsv, parseKrDate, parseNumber, MAX_UPLOAD_ROWS } from './display-csv';

const HEADER =
  '캠페인 이름,캠페인 ID,기간,캠페인 목적,캠페인 예산,총비용,노출수,평균 CPM,클릭수,평균 CPC,클릭률(%),총 전환수,구매완료 수,회원가입 수,장바구니 담기 수,총 전환매출액,구매완료 전환매출액,장바구니 전환매출액,총 전환율(%),총 전환당비용,총 광고수익률(%),구매완료 광고수익률(%)';
const TODAY = '2026-11-03';
// numbers are made up
const ROW1 = '테스트 부스트 업,9001,2026.11.02.,ADVoost 쇼핑,자동 할당,1000,200,5000,10,100,5.00,2,1,0,1,30000,20000,10000,20.00,500,3000.00,2000.00';
const ROW2 = '퀵스타트_테스트#01,9002,2026.11.01.,ADVoost 쇼핑,50000.000,"2,500",400,6250,"1,020",98,2.50,0,0,0,0,-,0,0,0.00,0,0.00,0.00';
const CSV = '﻿' + [HEADER, ROW1, ROW2].join('\r\n') + '\r\n';

describe('parseCsv', () => {
  it('handles BOM, CRLF, quotes, embedded commas/newlines and escaped quotes', () => {
    const r = parseCsv('﻿a,b,c\r\n"x,1","he said ""hi""","l1\nl2"\r\n\r\nlast,,\n');
    expect(r.map((x) => x.cells)).toEqual([
      ['a', 'b', 'c'],
      ['x,1', 'he said "hi"', 'l1\nl2'],
      ['last', '', ''],
    ]);
    expect(r.map((x) => x.line)).toEqual([1, 2, 5]);
  });
});

describe('value parsing', () => {
  it('numbers', () => {
    expect(parseNumber('1,234')).toBe(1234);
    expect(parseNumber('-')).toBe(0);
    expect(parseNumber('')).toBe(0);
    expect(parseNumber('3.50')).toBe(3.5);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('-5')).toBeNull();
    expect(parseNumber('1e9')).toBeNull();
  });
  it('dates', () => {
    expect(parseKrDate('2026.11.02.')).toBe('2026-11-02');
    expect(parseKrDate('2026-11-02')).toBe('2026-11-02');
    expect(parseKrDate('2026.02.30.')).toBeNull();
    expect(parseKrDate('내일')).toBeNull();
  });
});

describe('parseDisplayCsv', () => {
  it('parses the real header with BOM, CRLF, thousands separators and dashes', () => {
    const res = parseDisplayCsv(CSV, TODAY);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.errors).toEqual([]);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({
      date: '2026-11-02', campaignId: '9001', campaignName: '테스트 부스트 업', objective: 'ADVoost 쇼핑',
      cost: 1000, impressions: 200, clicks: 10, conversions: 2, purchases: 1, cartAdds: 1, convRevenue: 30000, purchaseRevenue: 20000,
    });
    expect(res.rows[1]).toMatchObject({ campaignName: '퀵스타트_테스트#01', cost: 2500, clicks: 1020, convRevenue: 0 });
  });

  it('matches columns by name regardless of order and whitespace; optional columns default to 0', () => {
    const csv = ' 클릭수 ,노출수,총 비용,기 간,캠페인 ID,캠페인 이름\n5,100,700,2026.11.01.,x1,이름\n';
    const res = parseDisplayCsv(csv, TODAY);
    expect(res).toMatchObject({ ok: true, errors: [] });
    if (res.ok) expect(res.rows[0]).toMatchObject({ campaignId: 'x1', cost: 700, clicks: 5, impressions: 100, conversions: 0, purchaseRevenue: 0, objective: null });
  });

  it('reports missing required columns', () => {
    const res = parseDisplayCsv('캠페인 이름,캠페인 ID,기간\na,1,2026.11.01.\n', TODAY);
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.error).toMatch(/총비용.*노출수.*클릭수/);
  });

  it('collects row errors with line numbers instead of failing the file', () => {
    const csv = [HEADER, ROW1, ROW1.replace('9001', '9003').replace('1000', 'abc'), ROW1.replace('2026.11.02.', '2026.11.09.').replace('9001', '9004'), ROW1, ROW1.replace('9001', '9005').replace('2026.11.02.', '2026.13.40.')].join('\n');
    const res = parseDisplayCsv(csv, TODAY);
    if (!res.ok) throw new Error(res.error);
    expect(res.rows).toHaveLength(1);
    expect(res.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    expect(res.errors[1].message).toMatch(/미래/);
    expect(res.errors[2].message).toMatch(/중복/);
  });

  it('allows tomorrow (KST tolerance) but not later', () => {
    const ok = parseDisplayCsv([HEADER, ROW1.replace('2026.11.02.', '2026.11.04.')].join('\n'), TODAY);
    expect(ok).toMatchObject({ ok: true, errors: [] });
  });

  it('truncates long strings and rejects negatives / huge numbers', () => {
    const long = 'ㄱ'.repeat(300);
    const res = parseDisplayCsv([HEADER, ROW1.replace('테스트 부스트 업', long), ROW1.replace('9001', '9002').replace('1000', '-1'), ROW1.replace('9001', '9003').replace(',1000,', ',999999999999999,')].join('\n'), TODAY);
    if (!res.ok) throw new Error(res.error);
    expect(res.rows[0].campaignName).toHaveLength(200);
    expect(res.errors).toHaveLength(2);
  });

  it('keeps formula-like strings as plain text (never executed; React escapes on display)', () => {
    const res = parseDisplayCsv([HEADER, ROW1.replace('테스트 부스트 업', '=HYPERLINK("x")').replace(/^([^,]*)/, '"=HYPERLINK(""x"")"')].join('\n'), TODAY);
    if (!res.ok) throw new Error(res.error);
    expect(res.rows[0].campaignName).toBe('=HYPERLINK("x")');
  });

  it('limits rows per upload', () => {
    const body = Array.from({ length: MAX_UPLOAD_ROWS + 1 }, (_, i) => ROW1.replace('9001', String(i))).join('\n');
    const res = parseDisplayCsv(HEADER + '\n' + body, TODAY);
    expect(res).toMatchObject({ ok: false });
  });
});

describe('decodeCsvBytes', () => {
  const CP949_HEX = 'c4b7c6e4c0ce20c0ccb8a72cc4b7c6e4c0ce2049442cb1e2b0a32cc4b7c6e4c0ce20b8f1c0fb2cc4b7c6e4c0ce20bfb9bbea2cc3d1baf1bfeb2cb3ebc3e2bcf62cc5acb8afbcf62cc3d120c0fcc8afbcf62cb1b8b8c5bfcfb7e120bcf62cc0e5b9d9b1b8b4cf20b4e3b1e220bcf62cc3d120c0fcc8afb8c5c3e2bed72cb1b8b8c5bfcfb7e120c0fcc8afb8c5c3e2bed70d0ac5d7bdbac6ae20c4b7c6e4c0ce2c3131312c323032362e31312e30322e2c4144566f6f737420bceec7ce2cc0dab5bf20c7d2b4e72c313230302c3330302c31322c312c312c302c35303030302c35303030300d0a';
  const cp949 = Uint8Array.from(Buffer.from(CP949_HEX, 'hex'));

  it('keeps valid UTF-8 (with BOM)', () => {
    const text = decodeCsvBytes(new TextEncoder().encode(CSV));
    expect(parseDisplayCsv(text, TODAY)).toMatchObject({ ok: true });
  });

  it('falls back to EUC-KR for an Excel CP949 re-save', () => {
    const text = decodeCsvBytes(cp949);
    const res = parseDisplayCsv(text, TODAY);
    expect(res).toMatchObject({ ok: true, errors: [] });
    if (res.ok) expect(res.rows[0]).toMatchObject({ campaignName: '테스트 캠페인', campaignId: '111', cost: 1200 });
  });

  it('decoder selection with an injected decoder', () => {
    const labels: string[] = [];
    const out = decodeCsvBytes(new Uint8Array([1]), (l) => {
      labels.push(l);
      return { decode: () => (l === 'utf-8' ? '��' : '캠페인 이름,캠페인 ID,기간,총비용,노출수,클릭수') };
    });
    expect(labels).toEqual(['utf-8', 'euc-kr']);
    expect(out).toContain('캠페인 이름');
  });
});
