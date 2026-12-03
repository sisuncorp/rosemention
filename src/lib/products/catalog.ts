import { BRAND_NAME } from '../brand';
/**
 * Same product sold on both stores (자사몰 상품명 ↔ 스마트스토어 상품명).
 * Matching is by name because the two stores share no product id (ids are remembered afterwards,
 * see queries/products.ts, so a renamed product keeps its grouping):
 * - 자사몰: exact match after normalising (variant/status tags, brand prefix, trailing "N포" removed).
 * - 스마트스토어: the product name (without bundle count / size tokens) followed only by an amount,
 *   so "…, 3개", "[정기구독] … x 90포" and "… 3포" trial add-ons count as the same product.
 * Pairs whose other side is null exist on one store only.
 *
 * TODO(장미맨숀): 상품 목록을 받으면 채운다. 예:
 *   ['카라멜 소파 01 (쿠션 증정)', '장미맨숀 카라멜 소파 01'],
 * 비어 있으면 상품별 표는 자사몰·스마트스토어 상품을 묶지 않고 각각 따로 보여 준다.
 */
const PAIRS: Array<[string | null, string | string[] | null]> = [];

/** Sales-variant and status tags that do not make a different product. */
const VARIANT_TAG = /^(\[(신제품|리뉴얼|첫구매|정기구독|공구|3개월 나눔배송|무료배송)\]|\((일시 품절|품절)\))\s*/;
const SIZE_TOKEN = /^\d[\d,.]*(ml|g|kg|l|포|개|병|박스)$/i;

/** Whitespace/`<br>` cleanup, variant tags and the brand prefix removed. */
export function coreName(name: string): string {
  let s = name.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
  for (let prev = ''; prev !== s; ) {
    prev = s;
    s = s.replace(VARIANT_TAG, '');
  }
  return s.startsWith(`${BRAND_NAME} `) ? s.slice(BRAND_NAME.length + 1).trim() : s;
}

function cafe24Key(name: string): string {
  return coreName(name).replace(/ \d+포$/, '');
}

/** Smartstore name without bundle count (", 3개") and trailing size tokens ("150ml 30포"). */
function smartstoreKey(name: string): string {
  const words = coreName(name).replace(/, ?\d+(개|박스)$/, '').split(' ');
  while (words.length > 1 && SIZE_TOKEN.test(words[words.length - 1])) words.pop();
  return words.join(' ');
}

/** Display name: the 자사몰 name without status tags, else the smartstore name. */
function displayName(cafe24: string | null, smartstore: string | null): string {
  const src = cafe24 ?? smartstore ?? '';
  let s = src.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(\[(신제품|리뉴얼)\]|\((일시 품절|품절)\))\s*/, '');
  return s;
}

export type ProductGroup = { id: string; name: string };

// The display name doubles as the stable group id (stored in product_links).
const GROUPS = PAIRS.map(([c, s]) => {
  const ss = s === null ? [] : Array.isArray(s) ? s : [s];
  const name = displayName(c, ss[0] ?? null);
  return { id: name, name, cafe24Key: c ? cafe24Key(c) : null, smartstoreKeys: ss.map(smartstoreKey) };
});
const BY_CAFE24 = new Map(GROUPS.filter((g) => g.cafe24Key).map((g) => [g.cafe24Key!, g]));
// Smartstore names are tried against both stores' names; longest first so "숨쉬는 유기농 야채수"
// never falls into "유기농 야채수".
const SS_KEYS = GROUPS.flatMap((g) => [...g.smartstoreKeys, ...(g.cafe24Key ? [g.cafe24Key] : [])].map((key) => ({ key, g }))).sort(
  (a, b) => b.key.length - a.key.length,
);
const GROUP_BY_ID = new Map(GROUPS.map((g) => [g.id, { id: g.id, name: g.name }]));

export function groupById(id: string): ProductGroup | null {
  return GROUP_BY_ID.get(id) ?? null;
}

/** `core` is `key` itself, or `key` followed by an amount (", 3개", " 150ml", " x 90포", " 3포"). */
function isKeyWithAmount(core: string, key: string): boolean {
  if (core === key) return true;
  if (!core.startsWith(key)) return false;
  return /^(,\s*\d| \d| x \d)/.test(core.slice(key.length));
}

export function cafe24Group(productName: string): ProductGroup | null {
  const g = BY_CAFE24.get(cafe24Key(productName));
  return g ? { id: g.id, name: g.name } : null;
}

export function smartstoreGroup(productName: string): ProductGroup | null {
  const core = coreName(productName);
  const hit = SS_KEYS.find(({ key }) => isKeyWithAmount(core, key));
  return hit ? { id: hit.g.id, name: hit.g.name } : null;
}
