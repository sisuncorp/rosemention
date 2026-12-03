import type { SearchAdClient } from './client';

export type CampaignConversion = { purchases: number; purchaseRevenue: number; cartAdds: number };

/** Column order of the AD_CONVERSION_DETAIL TSV (no header row). */
export const CONV_COLUMNS = [
  'date',
  'customerId',
  'campaignId',
  'adGroupId',
  'keywordId',
  'adId',
  'businessChannelId',
  'hours',
  'regionCode',
  'mediaCode',
  'pcMobile',
  'convMethod',
  'convType',
  'convCount',
  'convSales',
] as const;

/** Parse the TSV into per-campaign sums: 'purchase' → purchases/purchaseRevenue, 'add_to_cart' → cartAdds (direct + indirect). */
export function parseConversionTsv(tsv: string): Map<string, CampaignConversion> {
  const out = new Map<string, CampaignConversion>();
  for (const line of tsv.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = line.split('\t');
    if (c.length < 15) continue;
    const campaignId = c[2].trim();
    const type = c[12].trim();
    const count = Number(c[13]);
    const sales = Number(c[14]);
    if (!campaignId || (type !== 'purchase' && type !== 'add_to_cart')) continue;
    const cur = out.get(campaignId) ?? { purchases: 0, purchaseRevenue: 0, cartAdds: 0 };
    if (type === 'purchase') {
      cur.purchases += Number.isFinite(count) ? count : 0;
      cur.purchaseRevenue += Number.isFinite(sales) ? sales : 0;
    } else {
      cur.cartAdds += Number.isFinite(count) ? count : 0;
    }
    out.set(campaignId, cur);
  }
  return out;
}

type ReportJob = { reportJobId?: number | string; status?: string; downloadUrl?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetch one KST day's conversion detail report. Returns null when Naver has no data (status NONE) or the
 * report is no longer retained. Throws on ERROR / timeout. The job is deleted afterwards.
 */
export async function fetchConversionDay(
  client: SearchAdClient,
  day: string,
  opts: { timeoutMs?: number; pollMs?: number } = {},
): Promise<Map<string, CampaignConversion> | null> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const pollMs = opts.pollMs ?? 1500;
  const job = await client.post<ReportJob>('/stat-reports', { reportTp: 'AD_CONVERSION_DETAIL', statDt: `${day}T00:00:00.000Z` });
  const id = job.reportJobId;
  if (id === undefined || id === null) throw new Error('stat-report: reportJobId missing');
  try {
    const started = Date.now();
    let cur: ReportJob = job;
    while (cur.status !== 'BUILT') {
      if (cur.status === 'NONE') return null;
      if (cur.status === 'ERROR') throw new Error(`stat-report ${id}: ERROR`);
      if (Date.now() - started > timeoutMs) throw new Error(`stat-report ${id}: timeout (${cur.status})`);
      await sleep(pollMs);
      cur = await client.get<ReportJob>(`/stat-reports/${id}`);
    }
    if (!cur.downloadUrl) return new Map();
    return parseConversionTsv(await client.download(cur.downloadUrl));
  } finally {
    await client.delete(`/stat-reports/${id}`).catch(() => {});
  }
}
