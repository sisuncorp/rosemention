import { describe, expect, it } from 'vitest';
import { cafe24Group, smartstoreGroup } from './catalog';

const c = (n: string) => cafe24Group(n)?.name ?? null;
const s = (n: string) => smartstoreGroup(n)?.name ?? null;

// TODO(장미맨숀): 참든 상품 목록 기준 테스트. catalog.ts PAIRS를 채운 뒤 장미맨숀 상품으로 다시 쓴다.
describe.skip('product catalog matching', () => {
  it('merges 자사몰 variants (subscription, first purchase, status tags, <br>)', () => {
    expect(c('참든 숨쉬는 유기농 야채수')).toBe('참든 숨쉬는 유기농 야채수');
    expect(c('[정기구독] 숨쉬는 유기농 야채수')).toBe('참든 숨쉬는 유기농 야채수');
    expect(c('[3개월 나눔배송] 숨쉬는 유기농 야채수')).toBe('참든 숨쉬는 유기농 야채수');
    expect(c('[첫구매] 참든 유기농 블루베리 퓨레 100 14포')).toBe('참든 유기농 블루베리 퓨레 100');
    expect(c('(일시 품절) 참든 아이야미 도라지배즙')).toBe('참든 아이야미 도라지배즙');
    expect(c('[야채수&양배추세트]<br>숨쉬는야채수30포+양배추즙30포')).toBe('[야채수&양배추세트] 숨쉬는야채수30포+양배추즙30포');
    expect(c('[야채수&양배추세트]<br>숨쉬는야채수90포+양배추즙90포')).toBe('[야채수&양배추세트] 숨쉬는야채수90포+양배추즙90포');
    expect(c('[무료배송] 유기농 햇고구마 달수')).toBeNull();
  });

  it('merges smartstore bundle counts and subscription sizes without mixing similar names', () => {
    expect(s('참든 유기농 야채수 150ml 30포, 3개')).toBe('참든 유기농 야채수');
    expect(s('[정기구독] 참든 유기농 야채수 150ml x 90포')).toBe('참든 유기농 야채수');
    expect(s('참든 숨쉬는 유기농 야채수 150ml 30포, 2개')).toBe('참든 숨쉬는 유기농 야채수');
    expect(s('참든 아이야미 유기농 보리차 120ml, 40개')).toBe('참든 아이야미 보리차');
    expect(s('참든 유기농 현미차 500g 볶은 현미통차 유기현미볶음')).toBe('참든 유기현미볶음 500g');
    expect(s('참든 유기농 현미차 바르게담아 120ml 30포, 2개')).toBe('참든 현미차 바르게 담아');
    expect(s('[정기구독] 참든 유기농 CCA주스 100ml x 90포 까주스')).toBe('참든 유기농 CCA 주스');
    expect(s('[베스트셀러] 숨쉬는 유기농 야채수 30포+현미차 바르게담아 30포')).toBe('[베스트셀러] 숨쉬는야채수30포+현미바르게30포');
  });

  it('treats 3포 trial add-ons as the same product, but only when the name matches', () => {
    expect(s('숨쉬는 유기농 야채수 3포')).toBe('참든 숨쉬는 유기농 야채수');
    expect(s('유기농 CCA 주스 3포')).toBe('참든 유기농 CCA 주스');
    expect(s('아이야미 보리차 3포')).toBe('참든 아이야미 보리차');
    expect(s('참든 체험팩 3포')).toBe('참든 체험팩');
  });

  it('keeps different products apart', () => {
    expect(s('참든 배즙 맛있게담아 100ml 30포, 1개')).toBe('참든 배 맛있게 담아');
    expect(s('참든 도라지배즙 바르게담아 100ml 30포, 2개')).toBe('참든 도라지배즙 바르게 담아');
    expect(s('참든 아이야미 도라지배 100ml, 60개')).toBe('참든 아이야미 도라지배즙');
    expect(s('참든 수세미오이 바르게담아 100ml 30포, 1개')).toBe('참든 수세미오이즙 바르게 담아');
    expect(s('참든 아이야미 수세미오이즙 100ml, 20개')).toBe('참든 아이야미 수세미오이즙');
    expect(s('참든 유기농 세미쿨 360ml 1병 유기농 수세미액기스 수세미청 효능 효소 수세미쿨')).toBe('참든 유기농 세미쿨 수세미즙 발효액');
    expect(s('참든 유기농 매실청 스틱 100 20g 15포, 3개')).toBe('참든 유기농 매실청 스틱 100');
    expect(c('참든 매실 바르게 담아 1,000ml 매실액')).toBe('참든 매실 바르게 담아 1,000ml 매실액');
    expect(c('참든 아이야미 도라지배즙')).toBe('참든 아이야미 도라지배즙');
    expect(c('참든 도라지배즙 바르게 담아')).toBe('참든 도라지배즙 바르게 담아');
  });

  it('ignores status tags that come and go', () => {
    expect(c('(품절) 참든 사과 맛있게 담아')).toBe('참든 사과 맛있게 담아');
    expect(c('[리뉴얼] 참든 퍼플 야채수')).toBe('참든 퍼플 야채수');
  });

  it('leaves promotion-only listings unmatched', () => {
    expect(s('역대급할인_키즈')).toBeNull();
    expect(s('양배추&야채수 공구')).toBeNull();
    expect(s('유기농 야채수 공구')).toBeNull();
  });
});
