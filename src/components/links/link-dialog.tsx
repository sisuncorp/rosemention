'use client';
import { SHOP_ALLOWED_HOSTS, SHOP_DOMAIN, SHOP_HOME_URL } from '@/lib/brand';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveLinkAction } from '@/app/(admin)/links/actions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LINK_CHANNELS, shortUrl, suggestUtm } from '@/lib/queries/link-presets';
import { CopyButton } from './copy-button';

export type LinkFormValues = {
  id: number | null;
  name: string;
  destinationUrl: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  code: string;
};

export const EMPTY_LINK: LinkFormValues = {
  id: null,
  name: '',
  destinationUrl: SHOP_HOME_URL,
  channel: '',
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  utmContent: '',
  code: '',
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function LinkDialog({
  open,
  onOpenChange,
  initial,
  origin,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: LinkFormValues;
  origin: string;
}) {
  const [v, setV] = useState<LinkFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ code: string; finalUrl: string } | null>(null);
  const [pending, start] = useTransition();
  const [touchedUtm, setTouchedUtm] = useState(initial.id !== null);
  const editing = v.id !== null;
  const set = (k: keyof LinkFormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));

  function onChannel(e: React.ChangeEvent<HTMLInputElement>) {
    const channel = e.target.value;
    setV((p) => {
      const s = suggestUtm(channel);
      return touchedUtm || !s.source ? { ...p, channel } : { ...p, channel, utmSource: s.source, utmMedium: s.medium };
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveLinkAction(v.id, {
        name: v.name,
        destinationUrl: v.destinationUrl,
        channel: v.channel,
        utmSource: v.utmSource,
        utmMedium: v.utmMedium,
        utmCampaign: v.utmCampaign,
        utmContent: v.utmContent,
        code: v.code,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(editing ? '링크를 수정했습니다.' : '링크를 만들었습니다.');
      setDone({ code: res.code, finalUrl: res.finalUrl });
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {done ? (
          <>
            <DialogHeader>
              <DialogTitle>저장했습니다</DialogTitle>
              <DialogDescription>아래 짧은 링크를 채널에 공유하세요.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div>
                <div className="mb-1 text-xs text-muted-foreground">짧은 링크</div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{shortUrl(origin, done.code)}</code>
                  <CopyButton text={shortUrl(origin, done.code)} />
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs text-muted-foreground">최종 UTM 주소 (이동 후 주소)</div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{done.finalUrl}</code>
                  <CopyButton text={done.finalUrl} />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>닫기</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            <DialogHeader>
              <DialogTitle>{editing ? '추적 링크 수정' : '새 추적 링크'}</DialogTitle>
              <DialogDescription>{SHOP_DOMAIN} 주소로 이동하는 짧은 링크를 만듭니다.</DialogDescription>
            </DialogHeader>
            <Field label="이름 (필수)">
              <Input value={v.name} onChange={set('name')} required maxLength={100} placeholder="예: 9월 인스타 프로필 링크" />
            </Field>
            <Field label="이동할 주소 (필수)" hint={`${SHOP_ALLOWED_HOSTS.join(', ')} 주소만 가능합니다.`}>
              <Input value={v.destinationUrl} onChange={set('destinationUrl')} required type="url" />
            </Field>
            <Field label="채널">
              <Input value={v.channel} onChange={onChannel} required list="link-channels" maxLength={50} placeholder="선택하거나 직접 입력" />
              <datalist id="link-channels">
                {LINK_CHANNELS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="utm_source">
                <Input value={v.utmSource} onChange={(e) => { setTouchedUtm(true); set('utmSource')(e); }} maxLength={100} />
              </Field>
              <Field label="utm_medium">
                <Input value={v.utmMedium} onChange={(e) => { setTouchedUtm(true); set('utmMedium')(e); }} maxLength={100} />
              </Field>
              <Field label="utm_campaign">
                <Input value={v.utmCampaign} onChange={set('utmCampaign')} maxLength={100} />
              </Field>
              <Field label="utm_content (선택)">
                <Input value={v.utmContent} onChange={set('utmContent')} maxLength={100} />
              </Field>
            </div>
            <Field label="코드 (선택)" hint={editing ? '코드는 수정할 수 없습니다.' : '비워두면 7자리가 자동 생성됩니다. 영문, 숫자, _, - 3~32자.'}>
              <Input value={v.code} onChange={set('code')} disabled={editing} maxLength={32} placeholder="자동 생성" />
            </Field>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                취소
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? '저장 중...' : '저장'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
