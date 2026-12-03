import { UAParser } from 'ua-parser-js';

export type InappLabel =
  | 'KakaoTalk'
  | 'Instagram'
  | 'Facebook'
  | 'NaverApp'
  | 'Line'
  | 'DaumApp'
  | 'Band'
  | 'TikTok'
  | 'Cafe24App';

// Order matters: Instagram UA may also contain FB tokens, so it goes first.
const INAPP_RULES: ReadonlyArray<readonly [InappLabel, RegExp]> = [
  ['Instagram', /Instagram/i],
  ['KakaoTalk', /KAKAOTALK/i],
  ['Facebook', /FBAN|FBAV|FB_IAB|FBIOS/],
  ['NaverApp', /NAVER\(inapp/i],
  ['Line', /\bLine\//],
  ['DaumApp', /DaumApps/i],
  ['Band', /\bBAND\//i],
  ['TikTok', /musical_ly|BytedanceWebview|TikTok|trill/i],
  ['Cafe24App', /Cafe24Plus/i], // the shop's own Cafe24 app
];

export function detectInapp(ua: string): InappLabel | null {
  if (!ua) return null;
  for (const [label, re] of INAPP_RULES) if (re.test(ua)) return label;
  return null;
}

const BOT_PATTERNS: readonly RegExp[] = [
  /kakaotalk-scrap/i,
  /facebookexternalhit/i,
  /facebot/i,
  /\bYeti\b/,
  /Googlebot/i,
  /bingbot/i,
  /Twitterbot/i,
  /Slackbot/i,
  /Daum\/|Daumoa|DaumCrawler/i,
  /HeadlessChrome/i,
  /Applebot/i,
  /Bytespider/i,
  /AhrefsBot|SemrushBot|MJ12bot|DotBot/i,
  /Lighthouse/i,
  /bot\b|bot[\/;_ -]|crawler|spider|crawl/i,
];

export function isBot(ua: string): boolean {
  if (!ua || !ua.trim()) return true;
  return BOT_PATTERNS.some((re) => re.test(ua));
}

export type ParsedUa = {
  deviceType: 'desktop' | 'mobile' | 'tablet';
  os: string | null;
  osVersion: string | null;
  browser: string | null;
  browserVersion: string | null;
};

export function parseUa(ua: string): ParsedUa {
  const r = new UAParser(ua || '').getResult();
  const t = r.device.type;
  const deviceType: ParsedUa['deviceType'] =
    t === 'mobile' ? 'mobile' : t === 'tablet' ? 'tablet' : 'desktop';
  return {
    deviceType,
    os: r.os.name ?? null,
    osVersion: r.os.version ?? null,
    browser: r.browser.name ?? null,
    browserVersion: r.browser.version ?? null,
  };
}
