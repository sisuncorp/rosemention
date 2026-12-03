import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { chartViews, type ChartView } from '@/db/schema';
import { CHART_TYPES, MAX_VIEW_NAME, isValidRangeParam } from '@/lib/charts/url';
import { sanitizeMetricIds } from '@/lib/charts/metrics';

export const MAX_VIEWS = 50;

export const ViewInputSchema = z.object({
  name: z.string().trim().min(1, '이름을 입력해 주세요.').max(MAX_VIEW_NAME, `이름은 ${MAX_VIEW_NAME}자 이하로 입력해 주세요.`),
  metrics: z.array(z.string().max(80)).min(1, '지표를 하나 이상 선택해 주세요.').max(40),
  range: z.string().max(30).refine(isValidRangeParam, '기간 형식이 올바르지 않습니다.'),
  chart: z.enum(CHART_TYPES, { error: '그래프 종류가 올바르지 않습니다.' }).nullish(),
});

export type ViewResult = { ok: true; view: ChartView } | { ok: false; error: string };
export type DeleteResult = { ok: true } | { ok: false; error: string };

export async function listViews(db: Db): Promise<ChartView[]> {
  return db.select().from(chartViews).orderBy(asc(chartViews.createdAt), asc(chartViews.id));
}

/** 레지스트리에 없는 id 가 하나라도 있으면 거부(비활성 지표도 저장 불가). */
export async function createView(db: Db, input: unknown, adminId: number | null): Promise<ViewResult> {
  const p = ViewInputSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? '입력값을 확인해 주세요.' };
  const metrics = [...new Set(p.data.metrics)];
  const valid = sanitizeMetricIds(metrics);
  if (valid.length !== metrics.length) return { ok: false, error: '알 수 없거나 사용할 수 없는 지표가 포함되어 있습니다.' };
  if ((await listViews(db)).length >= MAX_VIEWS) return { ok: false, error: `저장된 보기는 최대 ${MAX_VIEWS}개입니다. 먼저 삭제해 주세요.` };
  const [view] = await db.insert(chartViews).values({ name: p.data.name, metrics, range: p.data.range, chart: p.data.chart ?? null, createdBy: adminId }).returning();
  return { ok: true, view };
}

export async function deleteView(db: Db, id: unknown): Promise<DeleteResult> {
  const p = z.number().int().positive().safeParse(id);
  if (!p.success) return { ok: false, error: '삭제할 보기를 확인해 주세요.' };
  const gone = await db.delete(chartViews).where(eq(chartViews.id, p.data)).returning({ id: chartViews.id });
  return gone.length ? { ok: true } : { ok: false, error: '이미 삭제되었거나 없는 보기입니다.' };
}
