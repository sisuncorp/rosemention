/** Pure helpers shared by server and client for tracked links. */
export const LINK_CHANNELS = ['Instagram', '카카오톡', 'Naver 블로그', 'Facebook', 'YouTube', 'Band', 'TikTok', '이메일', '기타'] as const;

const UTM_BY_CHANNEL: Record<string, { source: string; medium: string }> = {
  Instagram: { source: 'instagram', medium: 'social' },
  카카오톡: { source: 'kakao', medium: 'messenger' },
  'Naver 블로그': { source: 'naver', medium: 'blog' },
  Facebook: { source: 'facebook', medium: 'social' },
  YouTube: { source: 'youtube', medium: 'social' },
  Band: { source: 'band', medium: 'social' },
  TikTok: { source: 'tiktok', medium: 'social' },
  이메일: { source: 'email', medium: 'email' },
};

export function suggestUtm(channel: string): { source: string; medium: string } {
  return UTM_BY_CHANNEL[channel.trim()] ?? { source: '', medium: '' };
}

export const CODE_RE = /^[a-zA-Z0-9_-]{3,32}$/;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no i, l, o, 0, 1

export function generateCode(length = 7, rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < length; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

export function shortUrl(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/r/${code}`;
}

export type UtmFields = {
  destinationUrl: string;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
};

/** Destination URL with UTM params applied (what the visitor lands on, minus _lid). */
export function buildFinalUrl(l: UtmFields): string {
  try {
    const u = new URL(l.destinationUrl);
    const set = (k: string, v?: string | null) => {
      if (v && v.trim()) u.searchParams.set(k, v.trim());
    };
    set('utm_source', l.utmSource);
    set('utm_medium', l.utmMedium);
    set('utm_campaign', l.utmCampaign);
    set('utm_content', l.utmContent);
    return u.toString();
  } catch {
    return l.destinationUrl;
  }
}
