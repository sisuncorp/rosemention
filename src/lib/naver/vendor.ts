import { sql, type SQL } from 'drizzle-orm';

/**
 * 스마트스토어 "벤더 주문" 판정 규칙 (한 곳에서만 정의 — 바꿀 땐 이 파일만 수정).
 * 아래 둘 중 하나면 벤더 주문:
 *  (a) 협업상품: 상품명이 `[<업체>x<브랜드>]` 형태의 대괄호 태그로 시작 (예: `[마이드림x장미맨숀] 카라멜 소파`)
 *      - x/X 는 한글 등 비영문 글자에 붙어 있거나 양옆이 공백일 때만 인정 (`[BOX세트]`, `[Max 특가]` 같은 영문 단어 제외)
 *      - × 는 양쪽에 내용이 있으면 인정
 *  (b) 유입경로가 '쇼핑커넥트' (로 시작)
 * JS 정규식과 Postgres(ARE) 정규식 양쪽에서 같은 문자열로 동작하도록 작성.
 */
export const VENDOR_NAME_PATTERN =
  '^\\[(?:[^\\]]*[^\\]A-Za-z\\s][xX][^\\]A-Za-z\\s]|[^\\]]*[^\\]\\s]\\s+[xX]\\s+[^\\]\\s]|[^\\]]*[^\\]\\s]\\s*×\\s*[^\\]\\s])[^\\]]*\\]';
export const VENDOR_INFLOW_PREFIX = '쇼핑커넥트';

const nameRe = new RegExp(VENDOR_NAME_PATTERN);

export function isVendorOrder({ productName, inflowPath }: { productName?: string | null; inflowPath?: string | null }): boolean {
  if (productName && nameRe.test(productName.trim())) return true;
  return !!inflowPath && inflowPath.trim().startsWith(VENDOR_INFLOW_PREFIX);
}

/** SQL twin of isVendorOrder over smartstore_product_orders columns (null-safe: never returns null). */
export function vendorOrderSqlFor(productName: SQL | string = 'product_name', inflowPath: SQL | string = 'inflow_path'): SQL {
  const n = typeof productName === 'string' ? sql.raw(productName) : productName;
  const i = typeof inflowPath === 'string' ? sql.raw(inflowPath) : inflowPath;
  return sql`coalesce((btrim(${n}) ~ ${VENDOR_NAME_PATTERN}) or (btrim(${i}) like ${VENDOR_INFLOW_PREFIX + '%'}), false)`;
}

export const vendorOrderSql = vendorOrderSqlFor();

export type VendorMode = 'include' | 'exclude';
export function parseVendor(v: string | undefined): VendorMode {
  return v === 'exclude' ? 'exclude' : 'include';
}
/** AND-able condition for queries on smartstore_product_orders; true when vendor orders stay in. */
export function vendorFilterSql(mode: VendorMode): SQL {
  return mode === 'exclude' ? sql`not ${vendorOrderSql}` : sql`true`;
}
