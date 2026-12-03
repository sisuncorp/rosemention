import { describe, expect, it } from 'vitest';
import { createTestDb } from '@/db/client';
import { rows } from '@/lib/queries/util';
import { isVendorOrder, vendorOrderSqlFor } from './vendor';
import { sql } from 'drizzle-orm';

const YES = [
  '[마이드림x참든] 참든 유기농 야채수 특가',
  '[마이드림X참든] 야채수',
  '[마이드림 x 참든] 야채수',
  '[마이드림×참든] 야채수',
  ' [A업체x참든]세트',
];
const NO = [
  '[정기구독] 참든 야채수',
  '[베스트셀러] 참든',
  '[첫구매] 참든',
  '[야채수&양배추세트] 참든',
  '[가족야채수세트] 참든',
  '[베스트세트] 참든',
  '[BOX세트] 참든',
  '[Max 특가] 참든',
  '[x참든] 야채수',
  '[마이드림x] 야채수',
  '참든 [마이드림x참든]',
  '참든 야채수',
  '',
];

describe('isVendorOrder', () => {
  it.each(YES)('협업상품 %s', (productName) => expect(isVendorOrder({ productName, inflowPath: null })).toBe(true));
  it.each(NO)('일반상품 %s', (productName) => expect(isVendorOrder({ productName, inflowPath: '네이버 검색' })).toBe(false));
  it('쇼핑커넥트 유입', () => {
    expect(isVendorOrder({ productName: '참든 야채수', inflowPath: '쇼핑커넥트' })).toBe(true);
    expect(isVendorOrder({ productName: '참든 야채수', inflowPath: '쇼핑커넥트>기타' })).toBe(true);
    expect(isVendorOrder({ productName: '참든 야채수', inflowPath: '네이버쇼핑' })).toBe(false);
  });
  it('null 필드', () => {
    expect(isVendorOrder({ productName: null, inflowPath: null })).toBe(false);
    expect(isVendorOrder({})).toBe(false);
    expect(isVendorOrder({ productName: null, inflowPath: '쇼핑커넥트' })).toBe(true);
  });
});

describe('vendorOrderSql (Postgres)는 isVendorOrder와 같은 결과', () => {
  it('케이스 전부 일치', async () => {
    const db = await createTestDb();
    const cases = [...YES, ...NO].map((p) => ({ productName: p || null, inflowPath: null as string | null }));
    cases.push({ productName: '참든', inflowPath: '쇼핑커넥트' }, { productName: null, inflowPath: null }, { productName: null, inflowPath: '쇼핑커넥트' });
    for (const c of cases) {
      const [r] = await rows<{ v: boolean | null }>(db, sql`select ${vendorOrderSqlFor(sql`${c.productName}::text`, sql`${c.inflowPath}::text`)} as v`);
      expect([c.productName, c.inflowPath, r.v]).toEqual([c.productName, c.inflowPath, isVendorOrder(c)]);
    }
  });
});
