'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

export function CopyButton({ text, label = '복사', iconOnly = false }: { text: string; label?: string; iconOnly?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        toast.error('복사하지 못했습니다.');
        return;
      } finally {
        ta.remove();
      }
    }
    setDone(true);
    toast.success('복사했습니다.');
    setTimeout(() => setDone(false), 1500);
  }
  return (
    <Button type="button" variant="outline" size={iconOnly ? 'icon-sm' : 'sm'} onClick={copy} aria-label={label}>
      {done ? <Check /> : <Copy />}
      {iconOnly ? null : done ? '복사됨' : label}
    </Button>
  );
}
