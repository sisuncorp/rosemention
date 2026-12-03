/**
 * 회사(쇼핑몰)별 값은 이 파일에만 둔다. 다른 회사용으로 복제할 때는 이 파일과
 * src/lib/products/catalog.ts(상품 목록)만 바꾸면 된다.
 * 트래커(public/t.js)에도 번들되므로 process.env 등 서버 전용 코드를 넣지 않는다.
 */
export const BRAND_NAME = '장미맨숀';
export const APP_NAME = `${BRAND_NAME} 로그`;
/** 쇼핑몰 루트 도메인 (서브도메인 www., m. 포함 허용). */
export const SHOP_DOMAIN = 'rosamansion.com';
export const SHOP_HOME_URL = `https://${SHOP_DOMAIN}/`;
export const SHOP_ALLOWED_HOSTS = [SHOP_DOMAIN, `www.${SHOP_DOMAIN}`, `m.${SHOP_DOMAIN}`] as const;
/** 파일 이름 등에 쓰는 영문 식별자. */
export const APP_SLUG = 'rosamansion';

/** host가 쇼핑몰 도메인이거나 그 서브도메인인지. */
export function isShopHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === SHOP_DOMAIN || h.endsWith(`.${SHOP_DOMAIN}`);
}
