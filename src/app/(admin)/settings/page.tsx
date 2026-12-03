import { APP_NAME } from '@/lib/brand';
import { AdminList } from '@/components/settings/admin-list';
import { Cafe24Connect } from '@/components/settings/cafe24-connect';
import { InstallCode } from '@/components/settings/install-code';
import { PasswordForm } from '@/components/settings/password-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getDb } from '@/db/client';
import { requireAdmin } from '@/lib/auth/session';
import { cafe24Config, getToken } from '@/lib/cafe24/client';
import { getCafe24SyncState } from '@/lib/cafe24/sync';
import { env } from '@/lib/config';
import { formatKst } from '@/lib/format';
import { listAdmins } from '@/lib/queries/admins';

export const metadata = { title: `관리자 설정 · ${APP_NAME}` };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SP }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const db = getDb();
  const cfg = cafe24Config();
  const [list, cafe24Token, cafe24Sync] = await Promise.all([
    listAdmins(db),
    cfg ? getToken(db, cfg.mallId) : Promise.resolve(null),
    getCafe24SyncState(db),
  ]);
  const cafe24Result = typeof sp.cafe24 === 'string' ? sp.cafe24 : undefined;
  const admins = list.map((a) => ({
    id: a.id,
    username: a.username,
    name: a.name,
    lastLoginAt: a.lastLoginAt ? formatKst(a.lastLoginAt) : '',
    createdAt: formatKst(a.createdAt).slice(0, 10),
  }));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">관리자 설정</h1>
      <Card>
        <CardHeader><CardTitle>관리자 목록</CardTitle></CardHeader>
        <CardContent><AdminList admins={admins} meId={me.id} /></CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>내 비밀번호 변경</CardTitle></CardHeader>
          <CardContent><PasswordForm /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>설치 코드</CardTitle></CardHeader>
          <CardContent><InstallCode origin={env().appOrigin} /></CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle>카페24 연동</CardTitle></CardHeader>
        <CardContent>
          <Cafe24Connect
            mallId={cfg?.mallId ?? null}
            redirectUri={`${env().appOrigin}/api/cafe24/callback`}
            token={cafe24Token}
            sync={cafe24Sync}
            result={cafe24Result}
          />
        </CardContent>
      </Card>
    </div>
  );
}
