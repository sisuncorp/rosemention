'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { MAX_UPLOAD_BYTES } from '@/lib/ads/display-csv';
import { requireAdmin } from '@/lib/auth/session';
import { deleteRow, previewUpload, saveManual, saveUpload, type MutateResult, type PreviewResult, type SaveUploadResult } from '@/lib/queries/display-ads';
import { todayKst } from '@/lib/queries/range';

const TextSchema = z.string().min(1, '파일 내용이 비어 있습니다.').max(MAX_UPLOAD_BYTES, '파일이 너무 큽니다(최대 2MB).');

function refresh() {
  revalidatePath('/ads');
  revalidatePath('/');
}

export async function previewDisplayUploadAction(text: unknown): Promise<PreviewResult> {
  await requireAdmin();
  const p = TextSchema.safeParse(text);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  return previewUpload(getDb(), p.data, todayKst());
}

export async function saveDisplayUploadAction(text: unknown): Promise<SaveUploadResult> {
  const admin = await requireAdmin();
  const p = TextSchema.safeParse(text);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const res = await saveUpload(getDb(), p.data, admin.id, todayKst());
  if (res.ok) refresh();
  return res;
}

export async function saveDisplayManualAction(input: unknown): Promise<MutateResult> {
  const admin = await requireAdmin();
  const res = await saveManual(getDb(), input, admin.id, todayKst());
  if (res.ok) refresh();
  return res;
}

export async function deleteDisplayRowAction(date: unknown, campaignId: unknown): Promise<MutateResult> {
  await requireAdmin();
  const p = z.object({ date: z.string().max(20), campaignId: z.string().min(1).max(200) }).safeParse({ date, campaignId });
  if (!p.success) return { ok: false, error: '삭제할 행을 확인해 주세요.' };
  const res = await deleteRow(getDb(), p.data.date, p.data.campaignId);
  if (res.ok) refresh();
  return res;
}
