import { inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { events, linkClicks, links, sessions, visitors } from '@/db/schema';
import type { LinkInfo, NormalizedBatch } from './normalize';

export async function lookupLinks(db: Db, lids: string[]): Promise<Map<string, LinkInfo>> {
  const map = new Map<string, LinkInfo>();
  if (!lids.length) return map;
  const rows = await db
    .select({ id: linkClicks.id, channel: links.channel })
    .from(linkClicks)
    .innerJoin(links, sql`${links.id} = ${linkClicks.linkId}`)
    .where(inArray(linkClicks.id, lids));
  for (const r of rows) map.set(r.id.toLowerCase(), { channel: r.channel });
  return map;
}

export async function storeBatch(db: Db, b: NormalizedBatch): Promise<void> {
  if (!b.events.length || !b.startedAt || !b.lastSeenAt) return;

  await db.transaction(async (tx) => {
    const normal = b.events.filter((e) => e.row.eventType !== 'purchase').map((e) => e.row);
    if (normal.length) await tx.insert(events).values(normal);

    let newPurchases = 0;
    let newRevenue = 0;
    for (const e of b.events) {
      if (e.row.eventType !== 'purchase') continue;
      const res = await tx.insert(events).values(e.row).onConflictDoNothing().returning({ id: events.id });
      if (res.length) {
        newPurchases++;
        newRevenue += Number((e.row.props as { revenue?: number } | null)?.revenue ?? 0);
      }
    }

    const attr = b.touch ?? b.fallback!;
    const values = {
      sessionId: b.sessionId,
      visitorId: b.visitorId,
      startedAt: b.startedAt!,
      lastSeenAt: b.lastSeenAt!,
      landingPath: b.landingPath,
      channel: attr.attr.channel,
      source: attr.attr.source,
      medium: attr.attr.medium,
      campaign: attr.attr.campaign,
      inapp: attr.inapp,
      clickIds: attr.clickIds,
      linkClickId: attr.linkClickId,
      referrerHost: attr.referrerHost,
      pageviews: b.pageviews,
      isNewVisitor: b.isNewVisitor,
      hasPurchase: newPurchases > 0,
      revenue: String(newRevenue),
    };
    const set: Record<string, unknown> = {
      startedAt: sql`least(${sessions.startedAt}, excluded.started_at)`,
      lastSeenAt: sql`greatest(${sessions.lastSeenAt}, excluded.last_seen_at)`,
      pageviews: sql`${sessions.pageviews} + excluded.pageviews`,
      hasPurchase: sql`${sessions.hasPurchase} or excluded.has_purchase`,
      revenue: sql`${sessions.revenue} + excluded.revenue`,
    };
    if (b.touch) {
      // Only a non-direct, non-ignored attribution overwrites the session's channel.
      Object.assign(set, {
        channel: sql`excluded.channel`,
        source: sql`excluded.source`,
        medium: sql`excluded.medium`,
        campaign: sql`excluded.campaign`,
        inapp: sql`excluded.inapp`,
        clickIds: sql`excluded.click_ids`,
        linkClickId: sql`excluded.link_click_id`,
        referrerHost: sql`excluded.referrer_host`,
      });
    }
    await tx.insert(sessions).values(values).onConflictDoUpdate({ target: sessions.sessionId, set });

    const first = b.visitorFirst ?? attr;
    await tx
      .insert(visitors)
      .values({
        visitorId: b.visitorId,
        firstSeenAt: b.startedAt!,
        lastSeenAt: b.lastSeenAt!,
        visitCount: b.visitCount,
        firstChannel: first.attr.channel,
        firstSource: first.attr.source,
        firstMedium: first.attr.medium,
        firstCampaign: first.attr.campaign,
        firstInapp: first.inapp,
        firstLinkClickId: first.linkClickId,
      })
      .onConflictDoUpdate({
        target: visitors.visitorId,
        set: {
          firstSeenAt: sql`least(${visitors.firstSeenAt}, excluded.first_seen_at)`,
          lastSeenAt: sql`greatest(${visitors.lastSeenAt}, excluded.last_seen_at)`,
          visitCount: sql`greatest(${visitors.visitCount}, excluded.visit_count)`,
        },
      });
  });
}
