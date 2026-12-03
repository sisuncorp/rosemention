import { describe, expect, it } from 'vitest';
import { isAllowedDestination } from './destination';

describe('isAllowedDestination', () => {
  it.each([
    'https://www.rosamansion.com/',
    'https://rosamansion.com/product/a/1/',
    'https://m.rosamansion.com/index.html?x=1',
    'http://www.rosamansion.com/',
    'HTTPS://WWW.ROSAMANSION.COM/',
  ])('allows %s', (u) => expect(isAllowedDestination(u)).toBe(true));

  it.each([
    'https://evil.com/',
    'https://rosamansion.com.evil.com/',
    'https://evilrosamansion.com/',
    'https://www.rosamansion.com@evil.com/',
    'https://user:pw@www.rosamansion.com/',
    'https://evil.com/?u=https://www.rosamansion.com/',
    'https://shop.rosamansion.com/',
    'https://www.rosamansion.com:8443/',
    'https://www.rosamansion.com\\@evil.com/',
    'javascript:alert(1)',
    'ftp://www.rosamansion.com/',
    '//www.rosamansion.com/',
    '/relative',
    '',
    'https://www.rosamansion.com/ x',
  ])('rejects %s', (u) => expect(isAllowedDestination(u)).toBe(false));
});
