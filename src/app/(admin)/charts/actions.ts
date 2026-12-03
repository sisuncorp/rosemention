'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { createView, deleteView, type DeleteResult } from '@/lib/queries/chart-views';

export type SaveViewResult = { ok: true; id: number } | { ok: false; error: string };

export async function saveChartViewAction(input: unknown): Promise<SaveViewResult> {
  const admin = await requireAdmin();
  const res = await createView(getDb(), input, admin.id);
  if (!res.ok) return res;
  revalidatePath('/charts');
  return { ok: true, id: res.view.id };
}

export async function deleteChartViewAction(id: unknown): Promise<DeleteResult> {
  await requireAdmin();
  const res = await deleteView(getDb(), id);
  if (res.ok) revalidatePath('/charts');
  return res;
}
