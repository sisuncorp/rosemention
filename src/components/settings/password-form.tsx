'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { changePasswordAction } from '@/app/(admin)/settings/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function PasswordForm() {
  const [v, setV] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await changePasswordAction(v);
      if (!res.ok) return setError(res.error);
      toast.success('비밀번호를 변경했습니다.');
      setV({ current: '', next: '', confirm: '' });
    });
  }
  return (
    <form onSubmit={submit} className="grid max-w-sm gap-3">
      <div className="space-y-1"><Label className="text-xs">현재 비밀번호</Label><Input type="password" value={v.current} onChange={set('current')} required autoComplete="current-password" /></div>
      <div className="space-y-1"><Label className="text-xs">새 비밀번호 (12자 이상, 영문·숫자·특수문자 2가지 이상, 아이디 포함 불가)</Label><Input type="password" value={v.next} onChange={set('next')} required minLength={12} autoComplete="new-password" /></div>
      <div className="space-y-1"><Label className="text-xs">새 비밀번호 확인</Label><Input type="password" value={v.confirm} onChange={set('confirm')} required autoComplete="new-password" /></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div><Button type="submit" disabled={pending}>{pending ? '변경 중...' : '비밀번호 변경'}</Button></div>
    </form>
  );
}
