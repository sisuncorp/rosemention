import { describe, expect, it } from 'vitest';
import { detectInapp, isBot, parseUa } from './ua';

const UA = {
  kakaoIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.4.3',
  kakaoAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 KAKAOTALK/2409810 (INAPP)',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 340.0.2.28.97 (iPhone14,5; iOS 17_5; ko_KR; ko; scale=3.00; 1170x2532; 618405467)',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 Instagram 340.0.0.37.109 Android (34/14; 480dpi; 1080x2340; samsung; SM-S918N; dm3q; qcom; ko_KR; 618405467)',
  facebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.108;FBBV/600000;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/ko_KR;FBOP/5]',
  naver:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 1000; 12.3.0; 14PRO)',
  line:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.7.0',
  daum:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36 DaumApps/5.9.0',
  band:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 BAND/13.2.1',
  tiktok:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 trill_2023901030 musical_ly_2023901030 BytedanceWebview/d8a21c6',
  chromeDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  ipad:
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36',
  kakaoScrap: 'kakaotalk-scrap/1.0; +https://devtalk.kakao.com/',
  fbBot: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  yeti: 'Mozilla/5.0 (compatible; Yeti/1.1; +http://naver.me/spd)',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  twitter: 'Twitterbot/1.0',
  slack: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  daumBot: 'Mozilla/5.0 (compatible; Daum/4.1; +http://cs.daum.net/faq/15/4118.html?faqId=28966)',
  headless:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0.0.0 Safari/537.36',
  generic: 'SomeCrawler/2.0',
  spider: 'MySpider 1.0',
};

describe('detectInapp', () => {
  it.each([
    [UA.kakaoIos, 'KakaoTalk'],
    [UA.kakaoAndroid, 'KakaoTalk'],
    [UA.instagram, 'Instagram'],
    [UA.instagramAndroid, 'Instagram'],
    [UA.facebook, 'Facebook'],
    [UA.naver, 'NaverApp'],
    [UA.line, 'Line'],
    [UA.daum, 'DaumApp'],
    [UA.band, 'Band'],
    [UA.tiktok, 'TikTok'],
  ])('detects %#', (ua, label) => expect(detectInapp(ua)).toBe(label));

  it.each([UA.chromeDesktop, UA.safariIos, UA.androidChrome, ''])('returns null for normal browser %#', (ua) =>
    expect(detectInapp(ua)).toBeNull(),
  );
});

describe('isBot', () => {
  it.each([
    UA.kakaoScrap, UA.fbBot, UA.yeti, UA.googlebot, UA.bing, UA.twitter, UA.slack, UA.daumBot, UA.headless, UA.generic, UA.spider, '',
  ])('flags bot %#', (ua) => expect(isBot(ua)).toBe(true));

  it.each([UA.chromeDesktop, UA.safariIos, UA.androidChrome, UA.kakaoIos, UA.instagram, UA.naver, UA.daum, UA.line])(
    'passes human %#',
    (ua) => expect(isBot(ua)).toBe(false),
  );
});

describe('parseUa', () => {
  it('desktop chrome', () => {
    const r = parseUa(UA.chromeDesktop);
    expect(r.deviceType).toBe('desktop');
    expect(r.os).toBe('Windows');
    expect(r.browser).toBe('Chrome');
    expect(r.browserVersion).toMatch(/^126/);
  });
  it('safari iOS mobile', () => {
    const r = parseUa(UA.safariIos);
    expect(r.deviceType).toBe('mobile');
    expect(r.os).toBe('iOS');
    expect(r.osVersion).toBe('17.5');
    expect(r.browser).toMatch(/Safari/);
  });
  it('android mobile', () => {
    const r = parseUa(UA.androidChrome);
    expect(r.deviceType).toBe('mobile');
    expect(r.os).toBe('Android');
  });
  it('tablet', () => {
    expect(parseUa(UA.ipad).deviceType).toBe('tablet');
  });
  it('empty ua falls back to desktop with nulls', () => {
    expect(parseUa('')).toEqual({ deviceType: 'desktop', os: null, osVersion: null, browser: null, browserVersion: null });
  });
});

describe('Cafe24 shop app webview', () => {
  it('detects Cafe24Plus app UA', () => {
    expect(
      detectInapp(
        'Mozilla/5.0 (Linux; Android 16; SM-S911N Build/BP4A.251205.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.8037.106 Mobile Safari/537.36 Cafe24Plus [android] [charmden25] [1] [1.3.30550] [21]',
      ),
    ).toBe('Cafe24App');
  });
});
