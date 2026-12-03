'use client';

import { useState, useTransition } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { createAdminAction, deleteAdminAction } from '@/app/(admin)/settings/actions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export type AdminView = { id: number; username: string; name: string; lastLoginAt: string; createdAt: string };

function AddDialog({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ username: '', name: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createAdminAction(v);
      if (!res.ok) return setError(res.error);
      toast.success('관리자를 추가했습니다.');
      onClose();
    });
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-3">
          <DialogHeader>
            <DialogTitle>관리자 추가</DialogTitle>
            <DialogDescription>임시 비밀번호를 전달하고, 첫 로그인 후 변경하도록 안내하세요.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1"><Label className="text-xs">아이디</Label><Input value={v.username} onChange={set('username')} required autoComplete="off" /></div>
          <div className="space-y-1"><Label className="text-xs">이름</Label><Input value={v.name} onChange={set('name')} required /></div>
          <div className="space-y-1"><Label className="text-xs">임시 비밀번호 (12자 이상, 영문·숫자·특수문자 2가지 이상, 아이디 포함 불가)</Label><Input type="password" value={v.password} onChange={set('password')} required minLength={12} autoComplete="new-password" /></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>취소</Button>
            <Button type="submit" disabled={pending}>{pending ? '추가 중...' : '추가'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ target, onClose }: { target: AdminView; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function confirm() {
    setError(null);
    start(async () => {
      const res = await deleteAdminAction(target.id);
      if (!res.ok) return setError(res.error);
      toast.success('관리자를 삭제했습니다.');
      onClose();
    });
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>관리자 삭제</DialogTitle>
          <DialogDescription>
            {target.name}({target.username}) 계정을 삭제할까요? 로그인 중인 세션도 함께 종료됩니다.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button variant="destructive" disabled={pending} onClick={confirm}>{pending ? '삭제 중...' : '삭제'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AdminList({ admins, meId }: { admins: AdminView[]; meId: number }) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<AdminView | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setAdding(true)}><Plus /> 관리자 추가</Button>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>아이디</TableHead>
              <TableHead>이름</TableHead>
              <TableHead>마지막 로그인</TableHead>
              <TableHead>생성일</TableHead>
              <TableHead className="text-right">관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {admins.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.username}{a.id === meId && <span className="ml-1.5 text-xs text-muted-foreground">(나)</span>}</TableCell>
                <TableCell>{a.name}</TableCell>
                <TableCell className="tabular-nums">{a.lastLoginAt || '-'}</TableCell>
                <TableCell className="tabular-nums">{a.createdAt}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" disabled={a.id === meId} onClick={() => setDeleting(a)} aria-label={`${a.username} 삭제`}>
                    <Trash2 /> 삭제
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {deleting && <DeleteDialog target={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}
