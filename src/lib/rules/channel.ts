import { SHOP_DOMAIN } from '../brand';
export type AttributionInput = {
  linkChannel?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  clickIds?: Record<string, string> | null;
  referrer?: string | null;
  inapp?: string | null;
};

export type Attribution = {
  channel: string;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  isDirect: boolean;
  ignored: boolean;
};

export const CHANNEL_LABELS: readonly string[] = [
  'Naver 검색',
  'Naver 광고',
  'Naver 블로그',
  'Naver 카페',
  'Naver 쇼핑',
  'Google 검색',
  'Google Ads',
  'Daum 검색',
  'Bing 검색',
  'Instagram',
  'Facebook',
  'Meta 광고',
  'YouTube',
  '카카오톡',
  '카카오스토리',
  'Band',
  'TikTok',
  'TikTok 광고',
  '기타 추천',
  '이메일',
  'Direct',
  '카카오톡(인앱)',
  'Instagram(인앱)',
  'Facebook(인앱)',
  'Naver앱(인앱)',
  'Line(인앱)',
  'Daum앱(인앱)',
  'Band(인앱)',
  'TikTok(인앱)',
  '쇼핑몰 앱',
];

const INAPP_CHANNEL: Record<string, string> = {
  KakaoTalk: '카카오톡(인앱)',
  Instagram: 'Instagram(인앱)',
  Facebook: 'Facebook(인앱)',
  NaverApp: 'Naver앱(인앱)',
  Line: 'Line(인앱)',
  DaumApp: 'Daum앱(인앱)',
  Band: 'Band(인앱)',
  TikTok: 'TikTok(인앱)',
  Cafe24App: '쇼핑몰 앱',
};

// ---------- ignored referrers ----------

/** Host equals one of these or is a subdomain of them. */
const IGNORED_SUFFIXES: readonly string[] = [
  SHOP_DOMAIN,
  'cafe24.com',
  'cafe24.net',
  'cafe24api.com',
  'cafe24pg.com',
  // PG / easy-pay
  'inicis.com',
  'kcp.co.kr',
  'tosspayments.com',
  'toss.im',
  'nicepay.co.kr',
  'nicepg.co.kr',
  'kakaopay.com',
  'payco.com',
  'danal.co.kr',
  'kg-mobilians.com',
  'mobilians.co.kr',
  'settlebank.co.kr',
  'smartro.co.kr',
  'paypal.com',
  'pay.naver.com',
  'naverpay.com',
];

function cleanHost(host: string): string {
  return (host ?? '').trim().toLowerCase().replace(/\.$/, '');
}

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith('.' + suffix);
}

export function isIgnoredReferrer(host: string): boolean {
  const h = cleanHost(host);
  if (!h) return false;
  if (IGNORED_SUFFIXES.some((s) => hostMatches(h, s))) return true;
  if (h.includes('naverpay')) return true;
  return false;
}

// ---------- referrer host table ----------

function referrerHost(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const u = new URL(referrer);
    return cleanHost(u.hostname) || null;
  } catch {
    // maybe a bare host
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(referrer.trim())) return cleanHost(referrer);
    return null;
  }
}

// Android apps send `android-app://<package>/` as the referrer; the package name lands in the host.
const ANDROID_APP_CHANNEL: Record<string, string> = {
  'com.facebook.katana': 'Facebook',
  'com.facebook.orca': 'Facebook',
  'com.facebook.lite': 'Facebook',
  'com.instagram.android': 'Instagram',
  'com.instagram.barcelona': 'Facebook', // Threads
  'com.kakao.talk': '카카오톡',
  'com.kakao.story': '카카오스토리',
  'com.nhn.android.search': 'Naver 검색',
  'com.nhn.android.band': 'Band',
  'com.google.android.gm': '이메일',
  'com.google.android.youtube': 'YouTube',
  'com.zhiliaoapp.musically': 'TikTok',
  'com.ss.android.ugc.trill': 'TikTok',
  'net.daum.android.daum': 'Daum 검색',
};

function classifyReferrerHost(h: string): string {
  if (ANDROID_APP_CHANNEL[h]) return ANDROID_APP_CHANNEL[h];
  const is = (d: string) => hostMatches(h, d);
  if (is('naver.com')) {
    if (h === 'blog.naver.com' || h === 'm.blog.naver.com') return 'Naver 블로그';
    if (h === 'cafe.naver.com' || h === 'm.cafe.naver.com') return 'Naver 카페';
    if (
      h === 'shopping.naver.com' ||
      h === 'm.shopping.naver.com' ||
      h === 'search.shopping.naver.com' ||
      h === 'smartstore.naver.com' ||
      h === 'brand.naver.com'
    )
      return 'Naver 쇼핑';
    if (
      h === 'naver.com' ||
      h === 'www.naver.com' ||
      h === 'm.naver.com' ||
      /^(m\.|ssl\.)?search\.naver\.com$/.test(h)
    )
      return 'Naver 검색';
    return '기타 추천';
  }
  if (/^(www\.|m\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(h) || h === 'search.google.com' || h === 'com.google.android.googlequicksearchbox')
    return 'Google 검색';
  if (is('daum.net')) {
    if (h === 'daum.net' || h === 'www.daum.net' || h === 'm.daum.net' || /^(m\.)?search\.daum\.net$/.test(h))
      return 'Daum 검색';
    return '기타 추천';
  }
  if (is('bing.com')) return 'Bing 검색';
  if (is('instagram.com')) return 'Instagram';
  if (is('facebook.com') || h === 'fb.com' || h === 'fb.me' || h === 'l.messenger.com') return 'Facebook';
  if (is('youtube.com') || h === 'youtu.be') return 'YouTube';
  if (is('kakao.com')) {
    if (h === 'story.kakao.com') return '카카오스토리';
    if (h === 'kakao.com' || h === 'www.kakao.com' || h === 'talk.kakao.com' || h === 'open.kakao.com' || h === 'link.kakao.com')
      return '카카오톡';
    return '기타 추천';
  }
  if (is('kakaocorp.com') || h === 'kakaotalk.com') return '카카오톡';
  if (is('band.us')) return 'Band';
  if (is('tiktok.com')) return 'TikTok';
  return '기타 추천';
}

// ---------- utm normalization ----------

const PAID_MEDIUMS = new Set([
  'cpc', 'ppc', 'paid', 'paidsocial', 'paid_social', 'paid-social', 'ad', 'ads', 'cpm', 'display', 'cpv', 'sa', 'da', 'banner',
]);
const EMAIL_MEDIUMS = new Set(['email', 'e-mail', 'mail', 'newsletter', 'edm']);
const EMAIL_SOURCES = new Set(['email', 'e-mail', 'mail', 'newsletter', 'edm']);

function norm(s: string | null | undefined): string {
  return (s ?? '').trim().toLowerCase();
}

function channelFromUtm(sourceRaw: string | null | undefined, mediumRaw: string | null | undefined): string | null {
  const src = norm(sourceRaw);
  const med = norm(mediumRaw);
  if (!src && !med) return null;
  const paid = PAID_MEDIUMS.has(med);

  if (EMAIL_MEDIUMS.has(med) || EMAIL_SOURCES.has(src)) return '이메일';

  if (!src) return (mediumRaw ?? '').trim();

  // Meta {{site_source_name}}: an = Audience Network (ads only), msg = Messenger, th = Threads
  if (['an', 'audience_network'].includes(src)) return 'Meta 광고';
  if (['msg', 'messenger', 'th', 'threads'].includes(src)) return paid ? 'Meta 광고' : 'Facebook';
  if (['ig', 'instagram', 'insta', 'instagram.com'].includes(src)) return paid ? 'Meta 광고' : 'Instagram';
  if (['fb', 'facebook', 'facebook.com', 'meta'].includes(src)) return paid ? 'Meta 광고' : 'Facebook';
  if (['kakao', 'kakaotalk', 'kakao_talk', 'kakao-talk', 'katalk', '카카오', '카카오톡'].includes(src)) return '카카오톡';
  if (['kakaostory', 'kakao_story', 'kakao-story', '카카오스토리'].includes(src)) return '카카오스토리';
  if (src === 'naver' || src === 'naver.com' || src === '네이버') {
    if (paid) return 'Naver 광고';
    return 'Naver 검색';
  }
  if (['naver_ad', 'naver_ads', 'naver_gfa', 'naver_sa', 'naverad', 'naver-ad'].includes(src)) return 'Naver 광고';
  if (['naver_blog', 'naverblog', 'naver-blog', 'blog.naver'].includes(src)) return 'Naver 블로그';
  if (['naver_cafe', 'navercafe', 'naver-cafe', 'cafe.naver'].includes(src)) return 'Naver 카페';
  if (['naver_shopping', 'naver_shop', 'navershopping', 'naver-shopping'].includes(src)) return 'Naver 쇼핑';
  if (['google', 'google.com'].includes(src)) return paid ? 'Google Ads' : 'Google 검색';
  if (['google_ads', 'googleads', 'adwords', 'google-ads'].includes(src)) return 'Google Ads';
  if (['daum', 'daum.net', '다음'].includes(src)) return 'Daum 검색';
  if (['bing', 'bing.com'].includes(src)) return 'Bing 검색';
  if (['youtube', 'yt', 'youtube.com'].includes(src)) return 'YouTube';
  if (['band', 'naver_band', 'band.us'].includes(src)) return 'Band';
  if (['tiktok', 'tik_tok', 'tiktok.com'].includes(src)) return paid ? 'TikTok 광고' : 'TikTok';
  return (sourceRaw ?? '').trim();
}

// ---------- main ----------

export function classifyChannel(i: AttributionInput): Attribution {
  const utmSource = i.utmSource?.trim() || null;
  const utmMedium = i.utmMedium?.trim() || null;
  const utmCampaign = i.utmCampaign?.trim() || null;
  const result = (channel: string, source: string | null, medium: string | null): Attribution => ({
    channel,
    source,
    medium,
    campaign: utmCampaign,
    isDirect: channel === 'Direct',
    ignored: false,
  });

  // 1. tracked link
  if (i.linkChannel && i.linkChannel.trim()) {
    return result(i.linkChannel.trim(), utmSource, utmMedium);
  }

  // 2. utm
  if (utmSource || utmMedium) {
    const ch = channelFromUtm(utmSource, utmMedium);
    if (ch) return result(ch, utmSource ? norm(utmSource) : null, utmMedium ? norm(utmMedium) : null);
  }

  // 3. ad click ids
  const ids = i.clickIds ?? {};
  const has = (k: string) => Object.keys(ids).some((x) => x.toLowerCase() === k.toLowerCase() && ids[x]);
  if (has('gclid') || has('gbraid') || has('wbraid')) return result('Google Ads', 'google', 'cpc');
  if (has('fbclid')) return result('Meta 광고', 'meta', 'cpc');
  if (has('NaPm')) return result('Naver 광고', 'naver', 'cpc');
  if (has('ttclid')) return result('TikTok 광고', 'tiktok', 'cpc');

  // 4. referrer host (non-ignored)
  const host = referrerHost(i.referrer);
  const hostIgnored = host ? isIgnoredReferrer(host) : false;
  if (host && !hostIgnored) {
    const ch = classifyReferrerHost(host);
    const organicSearch = ['Naver 검색', 'Google 검색', 'Daum 검색', 'Bing 검색'].includes(ch);
    return result(ch, host, organicSearch ? 'organic' : 'referral');
  }

  // 5. in-app browser
  if (i.inapp && INAPP_CHANNEL[i.inapp]) {
    return result(INAPP_CHANNEL[i.inapp], i.inapp, 'inapp');
  }

  // 6. ignored referrer
  if (hostIgnored) {
    return { ...result('Direct', null, null), ignored: true };
  }

  // 7. direct
  return result('Direct', null, null);
}
