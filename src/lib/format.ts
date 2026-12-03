import { TIMEZONE } from '@/lib/config';

const krw = new Intl.NumberFormat('ko-KR', { style: 'currency', currency: 'KRW', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('ko-KR');

export const formatKrw = (n: number | string | null | undefined) => krw.format(Number(n ?? 0));
export const formatNum = (n: number | string | null | undefined) => num.format(Number(n ?? 0));
export const formatPct = (ratio: number, digits = 1) => `${(ratio * 100).toFixed(digits)}%`;

const kst = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** yyyy-MM-dd HH:mm:ss in KST. */
export function formatKst(d: Date | string | null | undefined): string {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return '';
  const p: Record<string, string> = {};
  for (const part of kst.formatToParts(date)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export const INAPP_LABELS: Record<string, string> = {
  KakaoTalk: '카카오톡',
  Instagram: 'Instagram',
  Facebook: 'Facebook',
  NaverApp: '네이버 앱',
  Line: 'Line',
  DaumApp: '다음 앱',
  Band: 'Band',
  TikTok: 'TikTok',
  Cafe24App: '쇼핑몰 앱',
};
export const inappLabel = (v: string | null | undefined) => (v ? (INAPP_LABELS[v] ?? v) : '일반 브라우저');
