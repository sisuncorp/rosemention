import { describe, expect, it } from 'vitest';
import { extractCampaignParams } from './params';

describe('extractCampaignParams', () => {
  it('extracts utm, click ids and _lid', () => {
    const r = extractCampaignParams(
      'https://www.rosamansion.com/?utm_source=ig&utm_medium=social&utm_campaign=spring&utm_term=t&utm_content=c&gclid=G1&fbclid=F1&NaPm=ct%3D1&_lid=0b8f3a52-1111-4222-8333-444455556666',
    );
    expect(r.utm).toEqual({ source: 'ig', medium: 'social', campaign: 'spring', term: 't', content: 'c' });
    expect(r.clickIds).toEqual({ gclid: 'G1', fbclid: 'F1', NaPm: 'ct=1' });
    expect(r.lid).toBe('0b8f3a52-1111-4222-8333-444455556666');
  });
  it('returns nulls when absent', () => {
    const r = extractCampaignParams('/product/a/1/');
    expect(r.utm.source).toBeNull();
    expect(r.clickIds).toEqual({});
    expect(r.lid).toBeNull();
  });
  it('handles all click ids and case-insensitive key names', () => {
    const r = extractCampaignParams('/?gbraid=a&wbraid=b&ttclid=c&msclkid=d&dclid=e&napm=f');
    expect(Object.keys(r.clickIds).sort()).toEqual(['NaPm', 'dclid', 'gbraid', 'msclkid', 'ttclid', 'wbraid']);
  });
  it('ignores empty values and survives garbage', () => {
    expect(extractCampaignParams('/?utm_source=&gclid=').utm.source).toBeNull();
    expect(extractCampaignParams('/?gclid=').clickIds).toEqual({});
    expect(() => extractCampaignParams('http://')).not.toThrow();
  });
  it('decodes Korean values', () => {
    expect(extractCampaignParams('/?utm_campaign=%EB%B4%84%EC%84%B8%EC%9D%BC').utm.campaign).toBe('봄세일');
  });
});
