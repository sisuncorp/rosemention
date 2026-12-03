import { APP_NAME } from '@/lib/brand';
import { redirect } from 'next/navigation';
import { getCurrentAdmin } from '@/lib/auth/session';
import { LoginForm } from './login-form';

export const metadata = { title: `로그인 · ${APP_NAME}` };
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await getCurrentAdmin()) redirect('/');
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-7 shadow-sm">
        <div className="mb-6">
          <h1 className="text-xl font-semibold tracking-tight">{APP_NAME}</h1>
          <p className="mt-1 text-sm text-muted-foreground">관리자 계정으로 로그인하세요.</p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
