import { describe, expect, it } from 'vitest';
import { createTestDb } from '@/db/client';
import { productLinks, smartstoreProductOrders } from '@/db/schema';
import { getTopProducts } from './products';
import { kst } from './test-fixture';

const po = (id: string, orderId: string, day: string, productId: string, name: string, cls: string | null, amount = 30000) => ({
  productOrderId: id,
  orderId,
  paymentDate: kst(`${day}T12:00:00`),
  productId,
  productName: name,
  productClass: cls,
  paymentAmount: String(amount),
});

describe('getTopProducts product identity', () => {
  // TODO(장미맨숀): 참든 상품 목록 기준 테스트. catalog.ts PAIRS를 채운 뒤 장미맨숀 상품으로 다시 쓴다.
  it.skip('keeps a renamed product in its group via the remembered product id', async () => {
    const db = await createTestDb();
    await db.insert(smartstoreProductOrders).values([
      po('P1', 'O1', '2026-10-10', '111', '참든 퍼플 야채수 100ml 30포, 1개', '단일상품'),
      // later renamed by an admin: the name alone matches nothing
      po('P2', 'O2', '2026-10-12', '111', '[가을특가] 보라색 야채수 30포', '단일상품'),
      // an add-on shares the main product id but must not be pulled in by it
      po('P3', 'O2', '2026-10-12', '111', '사은품 텀블러', '추가구성상품', 0),
    ]);
    const day1 = { from: '2026-10-10', to: '2026-10-10' };
    expect((await getTopProducts(db, day1, 10, 'smartstore'))[0].name).toBe('참든 퍼플 야채수');
    expect(await db.select().from(productLinks)).toMatchObject([{ store: 'smartstore', productId: '111', groupId: '참든 퍼플 야채수' }]);

    const day2 = await getTopProducts(db, { from: '2026-10-12', to: '2026-10-12' }, 10, 'smartstore');
    expect(day2.map((p) => [p.name, p.orders])).toEqual([
      ['참든 퍼플 야채수', 1],
      ['사은품 텀블러', 1],
    ]);
    expect(day2[0].smartstore?.names).toEqual(['[가을특가] 보라색 야채수 30포']);
  });

  it('groups an unmatched listing by product id across renames, showing the newest name', async () => {
    const db = await createTestDb();
    await db.insert(smartstoreProductOrders).values([
      po('A1', 'O1', '2026-10-10', '222', '양배추&야채수 공구', '단일상품'),
      po('A2', 'O2', '2026-10-11', '222', '참든 x 희정님', '단일상품'),
    ]);
    const rows = await getTopProducts(db, { from: '2026-10-10', to: '2026-10-11' }, 10, 'smartstore');
    expect(rows.map((p) => [p.name, p.orders])).toEqual([['참든 x 희정님', 2]]);
  });
});
