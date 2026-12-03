'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { buildFinalUrl } from '@/lib/queries/link-presets';
import { createLink, setLinkArchived, updateLink, type LinkInput } from '@/lib/queries/links';

export type SaveLinkResult =
  | { ok: true; code: string; finalUrl: string }
  | { ok: false; error: string };

export async function saveLinkAction(id: number | null, input: LinkInput): Promise<SaveLinkResult> {
  const admin = await requireAdmin();
  const db = getDb();
  const res = id ? await updateLink(db, id, input) : await createLink(db, input, admin.id);
  if (!res.ok) return res;
  revalidatePath('/links');
  return { ok: true, code: res.link.code, finalUrl: buildFinalUrl(res.link) };
}

export async function archiveLinkAction(id: number, archived: boolean): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  const res = await setLinkArchived(getDb(), id, archived);
  if (res.ok) revalidatePath('/links');
  return res.ok ? { ok: true } : res;
}
