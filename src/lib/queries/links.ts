import { SHOP_DOMAIN } from '@/lib/brand';
import { desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { links, type Link } from '@/db/schema';
import { isAllowedDestination } from '@/lib/rules/destination';
import { CODE_RE, generateCode } from './link-presets';
import { rows } from './util';

export const DEST_ERROR = `${SHOP_DOMAIN} 주소만 사용할 수 있습니다.`;
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max}자 이하로 입력해 주세요.`)
    .optional()
    .transform((v) => (v ? v : null));

export const linkInputSchema = z.object({
  name: z.string().trim().min(1, '이름을 입력해 주세요.').max(100, '이름은 100자 이하로 입력해 주세요.'),
  destinationUrl: z
    .string()
    .trim()
    .min(1, '이동할 주소를 입력해 주세요.')
    .max(2000)
    .refine(isAllowedDestination, DEST_ERROR),
  channel: z.string().trim().min(1, '채널을 선택해 주세요.').max(50),
  utmSource: opt(100),
  utmMedium: opt(100),
  utmCampaign: opt(100),
  utmContent: opt(100),
  code: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || CODE_RE.test(v), '코드는 영문, 숫자, _, - 3~32자로 입력해 주세요.'),
});
export type LinkInput = z.input<typeof linkInputSchema>;

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const firstError = (e: z.ZodError) => e.issues[0]?.message ?? '입력값을 확인해 주세요.';

export async function createLink(db: Db, input: LinkInput, adminId: number | null): Promise<Result<{ link: Link }>> {
  const parsed = linkInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { code: custom, ...rest } = parsed.data;

  if (custom) {
    const [dup] = await db.select({ id: links.id }).from(links).where(eq(links.code, custom)).limit(1);
    if (dup) return { ok: false, error: '이미 사용 중인 코드입니다.' };
    const [link] = await db.insert(links).values({ ...rest, code: custom, createdBy: adminId }).returning();
    return { ok: true, link };
  }
  for (let i = 0; i < 8; i++) {
    const code = generateCode();
    const [link] = await db
      .insert(links)
      .values({ ...rest, code, createdBy: adminId })
      .onConflictDoNothing({ target: links.code })
      .returning();
    if (link) return { ok: true, link };
  }
  return { ok: false, error: '코드 생성에 실패했습니다. 다시 시도해 주세요.' };
}

/** Code is immutable after creation (short links are already shared). */
export async function updateLink(db: Db, id: number, input: LinkInput): Promise<Result<{ link: Link }>> {
  const parsed = linkInputSchema.safeParse({ ...input, code: undefined });
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { code: _code, ...rest } = parsed.data;
  void _code;
  const [link] = await db.update(links).set(rest).where(eq(links.id, id)).returning();
  if (!link) return { ok: false, error: '링크를 찾을 수 없습니다.' };
  return { ok: true, link };
}

export async function setLinkArchived(db: Db, id: number, archived: boolean): Promise<Result> {
  const [link] = await db
    .update(links)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(links.id, id))
    .returning({ id: links.id });
  return link ? { ok: true } : { ok: false, error: '링크를 찾을 수 없습니다.' };
}

export type LinkWithStats = Link & { clicks: number; orders: number; revenue: number };

export async function listLinks(db: Db, opts: { archived?: boolean } = {}): Promise<LinkWithStats[]> {
  const list = await db
    .select()
    .from(links)
    .where(opts.archived ? isNotNull(links.archivedAt) : isNull(links.archivedAt))
    .orderBy(desc(links.createdAt));
  if (list.length === 0) return [];
  const stats = await rows<{ link_id: number; clicks: number; orders: number; revenue: number }>(
    db,
    sql`select l.id as link_id,
        (select count(*) from link_clicks c where c.link_id = l.id and not c.is_bot)::int as clicks,
        (select count(*) from sessions s join link_clicks c on c.id = s.link_click_id
          where c.link_id = l.id and s.has_purchase)::int as orders,
        (select coalesce(sum(s.revenue), 0) from sessions s join link_clicks c on c.id = s.link_click_id
          where c.link_id = l.id)::float8 as revenue
      from links l where ${opts.archived ? sql`l.archived_at is not null` : sql`l.archived_at is null`}`,
  );
  const map = new Map(stats.map((s) => [Number(s.link_id), s]));
  return list.map((l) => ({
    ...l,
    clicks: Number(map.get(l.id)?.clicks ?? 0),
    orders: Number(map.get(l.id)?.orders ?? 0),
    revenue: Number(map.get(l.id)?.revenue ?? 0),
  }));
}

