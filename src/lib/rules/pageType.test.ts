import { describe, expect, it } from 'vitest';
import { classifyPageType } from './pageType';

describe('classifyPageType', () => {
  it.each([
    ['/', 'main'],
    ['/index.html', 'main'],
    ['/?utm_source=a', 'main'],
    ['/product/list.html?cate_no=24', 'category'],
    ['/category/new/24/', 'category'],
    ['/product/detail.html?product_no=45', 'product'],
    ['/product/참든-머그컵/45/category/24/display/1/', 'product'],
    ['/product/%EC%B0%B8%EB%93%A0-%EB%A8%B8%EA%B7%B8/45/', 'product'],
    ['/surl/P/45', 'product'],
    ['/order/basket.html', 'cart'],
    ['/order/orderform.html?basket_type=a', 'checkout'],
    ['/order/order_result.html?order_id=20261014-0000001', 'order_complete'],
    ['/member/join.html', 'join'],
    ['/member/login.html?returnUrl=/', 'login'],
    ['/board/free/list.html', 'board'],
    ['/product/search.html?keyword=a', 'other'],
    ['/myshop/index.html', 'other'],
    ['https://www.rosamansion.com/order/basket.html', 'cart'],
    ['/%E0%A4%A', 'other'],
    // mobile skin variants and Cafe24 multi-shop prefix (seen on m.rosamansion.com)
    ['/product/list_thumb.html?cate_no=47', 'category'],
    ['/product/list_gallery.html?cate_no=47', 'category'],
    ['/shop1/order/basket.html', 'cart'],
    ['/shop1/order/orderform.html', 'checkout'],
    ['/shop1/order/order_result.html?order_id=1', 'order_complete'],
    ['/shop2/product/detail.html?product_no=45', 'product'],
    ['/shop1/', 'main'],
    ['/shop1/index.html', 'main'],
  ])('%s -> %s', (p, t) => {
    expect(classifyPageType(p)).toBe(t);
  });
});

import { pageKind } from '../../tracker/cafe24';

describe('tracker pageKind (inlined copy) agrees on prefixed/mobile paths', () => {
  it.each([
    ['/shop1/order/order_result.html', 'order_complete'],
    ['/shop1/order/orderform.html', 'checkout'],
    ['/product/list_thumb.html', 'category'],
    ['/shop1/product/detail.html', 'product'],
    ['/order/order_result.html', 'order_complete'],
    ['/myshop/index.html', ''],
  ])('%s -> %s', (p, t) => {
    expect(pageKind(p)).toBe(t);
  });
});
