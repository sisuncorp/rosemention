import { describe, expect, it } from 'vitest';
import { CHANNEL_LABELS, classifyChannel, isIgnoredReferrer } from './channel';

const ch = (i: Parameters<typeof classifyChannel>[0]) => classifyChannel(i).channel;

describe('classifyChannel priority', () => {
  it('1. link channel wins over everything', () => {
    const r = classifyChannel({
      linkChannel: '인스타 스토리',
      utmSource: 'naver',
      utmMedium: 'cpc',
      clickIds: { gclid: 'x' },
      referrer: 'https://www.google.com/',
      inapp: 'KakaoTalk',
    });
    expect(r.channel).toBe('인스타 스토리');
    expect(r.isDirect).toBe(false);
    expect(r.ignored).toBe(false);
  });

  it('2. utm beats click id, referrer and inapp', () => {
    expect(ch({ utmSource: 'kakao', clickIds: { gclid: 'x' }, referrer: 'https://www.google.com/', inapp: 'Instagram' })).toBe('카카오톡');
  });

  it('3. click ids beat referrer and inapp', () => {
    expect(ch({ clickIds: { gclid: 'x' }, referrer: 'https://www.naver.com/', inapp: 'Instagram' })).toBe('Google Ads');
    expect(ch({ clickIds: { gbraid: 'x' } })).toBe('Google Ads');
    expect(ch({ clickIds: { fbclid: 'x' } })).toBe('Meta 광고');
    expect(ch({ clickIds: { NaPm: 'x' } })).toBe('Naver 광고');
    expect(ch({ clickIds: { ttclid: 'x' } })).toBe('TikTok 광고');
  });

  it('4. referrer beats inapp', () => {
    expect(ch({ referrer: 'https://l.instagram.com/?u=x', inapp: 'KakaoTalk' })).toBe('Instagram');
  });

  it('5. inapp when no referrer', () => {
    expect(ch({ inapp: 'KakaoTalk' })).toBe('카카오톡(인앱)');
    expect(ch({ inapp: 'Instagram' })).toBe('Instagram(인앱)');
    expect(ch({ inapp: 'Facebook' })).toBe('Facebook(인앱)');
    expect(ch({ inapp: 'NaverApp' })).toBe('Naver앱(인앱)');
    expect(ch({ inapp: 'Line' })).toBe('Line(인앱)');
    expect(ch({ inapp: 'DaumApp' })).toBe('Daum앱(인앱)');
    expect(ch({ inapp: 'Band' })).toBe('Band(인앱)');
    expect(ch({ inapp: 'TikTok' })).toBe('TikTok(인앱)');
  });

  it('6. ignored referrer -> Direct with ignored=true', () => {
    const r = classifyChannel({ referrer: 'https://www.rosamansion.com/product/a/1/' });
    expect(r).toMatchObject({ channel: 'Direct', isDirect: true, ignored: true });
    expect(classifyChannel({ referrer: 'https://stdpay.inicis.com/' }).ignored).toBe(true);
    expect(classifyChannel({ referrer: 'https://pay.naver.com/x' })).toMatchObject({ channel: 'Direct', ignored: true });
  });

  it('inapp beats ignored referrer', () => {
    const r = classifyChannel({ referrer: 'https://m.rosamansion.com/', inapp: 'KakaoTalk' });
    expect(r.channel).toBe('카카오톡(인앱)');
    expect(r.ignored).toBe(false);
  });

  it('7. direct', () => {
    expect(classifyChannel({})).toMatchObject({ channel: 'Direct', isDirect: true, ignored: false });
    expect(classifyChannel({ referrer: '' })).toMatchObject({ channel: 'Direct', ignored: false });
    expect(classifyChannel({ referrer: 'not a url' }).channel).toBe('Direct');
  });
});

describe('utm normalization', () => {
  it.each([
    [{ utmSource: 'ig' }, 'Instagram'],
    [{ utmSource: 'Instagram', utmMedium: 'social' }, 'Instagram'],
    [{ utmSource: 'instagram', utmMedium: 'cpc' }, 'Meta 광고'],
    [{ utmSource: 'fb' }, 'Facebook'],
    [{ utmSource: 'facebook', utmMedium: 'paid' }, 'Meta 광고'],
    [{ utmSource: 'fb', utmMedium: 'cpc' }, 'Meta 광고'],
    [{ utmSource: 'kakao' }, '카카오톡'],
    [{ utmSource: 'kakaotalk', utmMedium: 'message' }, '카카오톡'],
    [{ utmSource: 'naver', utmMedium: 'cpc' }, 'Naver 광고'],
    [{ utmSource: 'naver', utmMedium: 'blog' }, 'Naver 검색'],
    [{ utmSource: 'naver_blog' }, 'Naver 블로그'],
    [{ utmSource: 'google', utmMedium: 'cpc' }, 'Google Ads'],
    [{ utmSource: 'google', utmMedium: 'organic' }, 'Google 검색'],
    [{ utmSource: 'newsletter', utmMedium: 'email' }, '이메일'],
    [{ utmSource: 'brevo', utmMedium: 'email' }, '이메일'],
    [{ utmSource: 'tiktok', utmMedium: 'cpc' }, 'TikTok 광고'],
    [{ utmSource: 'tiktok' }, 'TikTok'],
    [{ utmSource: 'youtube' }, 'YouTube'],
    [{ utmSource: 'band' }, 'Band'],
    [{ utmSource: 'weverse' }, 'weverse'],
    [{ utmMedium: 'email' }, '이메일'],
  ])('%j -> %s', (input, expected) => expect(ch(input)).toBe(expected));

  it('keeps campaign and normalized source/medium', () => {
    const r = classifyChannel({ utmSource: 'IG', utmMedium: 'Social', utmCampaign: 'spring' });
    expect(r).toMatchObject({ source: 'ig', medium: 'social', campaign: 'spring' });
  });
});

describe('referrer table', () => {
  it.each([
    ['https://search.naver.com/search.naver?query=x', 'Naver 검색'],
    ['https://m.search.naver.com/search.naver?query=x', 'Naver 검색'],
    ['https://www.naver.com/', 'Naver 검색'],
    ['https://blog.naver.com/abc', 'Naver 블로그'],
    ['https://m.blog.naver.com/abc', 'Naver 블로그'],
    ['https://cafe.naver.com/abc', 'Naver 카페'],
    ['https://m.cafe.naver.com/abc', 'Naver 카페'],
    ['https://shopping.naver.com/', 'Naver 쇼핑'],
    ['https://search.shopping.naver.com/', 'Naver 쇼핑'],
    ['https://smartstore.naver.com/x', 'Naver 쇼핑'],
    ['https://www.google.com/', 'Google 검색'],
    ['https://www.google.co.kr/', 'Google 검색'],
    ['https://search.daum.net/search?q=x', 'Daum 검색'],
    ['https://www.bing.com/search?q=x', 'Bing 검색'],
    ['https://l.instagram.com/?u=x', 'Instagram'],
    ['https://www.instagram.com/', 'Instagram'],
    ['https://m.facebook.com/', 'Facebook'],
    ['https://l.facebook.com/l.php', 'Facebook'],
    ['https://www.youtube.com/watch?v=1', 'YouTube'],
    ['https://youtu.be/x', 'YouTube'],
    ['https://story.kakao.com/x', '카카오스토리'],
    ['https://open.kakao.com/o/x', '카카오톡'],
    ['https://band.us/band/1', 'Band'],
    ['https://m.band.us/', 'Band'],
    ['https://www.tiktok.com/', 'TikTok'],
    ['https://some-blog.example.com/post', '기타 추천'],
    ['https://mail.google.com/', '기타 추천'],
  ])('%s -> %s', (ref, expected) => expect(ch({ referrer: ref })).toBe(expected));

  it('organic search referrals have medium organic', () => {
    expect(classifyChannel({ referrer: 'https://www.google.com/' }).medium).toBe('organic');
    expect(classifyChannel({ referrer: 'https://blog.naver.com/a' }).medium).toBe('referral');
  });

  it('every produced channel is in CHANNEL_LABELS', () => {
    for (const label of ['Naver 검색', 'Meta 광고', '카카오톡(인앱)', 'Direct', '기타 추천', '이메일', 'TikTok 광고']) {
      expect(CHANNEL_LABELS).toContain(label);
    }
    expect(new Set(CHANNEL_LABELS).size).toBe(CHANNEL_LABELS.length);
  });
});

describe('isIgnoredReferrer', () => {
  it.each([
    'rosamansion.com', 'www.rosamansion.com', 'm.rosamansion.com', 'ec-admin.cafe24.com', 'cafe24.com',
    'stdpay.inicis.com', 'mobile.inicis.com', 'pg.kcp.co.kr', 'payment-gateway.tosspayments.com', 'pay.nicepay.co.kr',
    'online-pay.kakaopay.com', 'pay.naver.com', 'order.pay.naver.com', 'api.naverpay.com', 'www.payco.com', 'wpay.danal.co.kr',
  ])('ignores %s', (h) => expect(isIgnoredReferrer(h)).toBe(true));

  it.each(['www.naver.com', 'google.com', 'evilrosamansion.com', 'rosamansion.com.evil.com', 'instagram.com', ''])(
    'does not ignore %s',
    (h) => expect(isIgnoredReferrer(h)).toBe(false),
  );
});

describe('Meta site_source_name values and Android app referrers (seen in prod)', () => {
  it.each([
    [{ utmSource: 'an', utmMedium: 'paid' }, 'Meta 광고'],
    [{ utmSource: 'an' }, 'Meta 광고'],
    [{ utmSource: 'msg', utmMedium: 'paid' }, 'Meta 광고'],
    [{ utmSource: 'th', utmMedium: 'paid' }, 'Meta 광고'],
    [{ utmSource: 'ig', utmMedium: 'paid' }, 'Meta 광고'],
    [{ referrer: 'android-app://com.facebook.katana/' }, 'Facebook'],
    [{ referrer: 'android-app://com.instagram.android/' }, 'Instagram'],
    [{ referrer: 'android-app://com.kakao.talk/' }, '카카오톡'],
    [{ referrer: 'android-app://com.nhn.android.search/' }, 'Naver 검색'],
    [{ referrer: 'android-app://com.nhn.android.band/' }, 'Band'],
    [{ referrer: 'android-app://com.google.android.gm/' }, '이메일'],
    [{ inapp: 'Cafe24App' }, '쇼핑몰 앱'],
  ])('%j -> %s', (input, ch) => {
    expect(classifyChannel(input).channel).toBe(ch);
  });
});
