export type CampaignParams = {
  utm: {
    source: string | null;
    medium: string | null;
    campaign: string | null;
    term: string | null;
    content: string | null;
  };
  clickIds: Record<string, string>;
  lid: string | null;
};

export const CLICK_ID_KEYS = [
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'NaPm',
  'ttclid',
  'msclkid',
  'dclid',
] as const;

const CLICK_ID_LOOKUP = new Map(CLICK_ID_KEYS.map((k) => [k.toLowerCase(), k]));

function clean(v: string | null | undefined): string | null {
  if (v == null) return null;
  const t = v.trim();
  return t ? t : null;
}

export function extractCampaignParams(url: string): CampaignParams {
  let sp: URLSearchParams;
  try {
    sp = new URL(url, 'https://placeholder.invalid').searchParams;
  } catch {
    sp = new URLSearchParams();
  }
  const get = (k: string) => clean(sp.get(k));
  const clickIds: Record<string, string> = {};
  for (const [k, v] of sp.entries()) {
    const canon = CLICK_ID_LOOKUP.get(k.toLowerCase());
    const val = clean(v);
    if (canon && val && !(canon in clickIds)) clickIds[canon] = val;
  }
  return {
    utm: {
      source: get('utm_source'),
      medium: get('utm_medium'),
      campaign: get('utm_campaign'),
      term: get('utm_term'),
      content: get('utm_content'),
    },
    clickIds,
    lid: get('_lid'),
  };
}
