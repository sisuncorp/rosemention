import { CopyButton } from '@/components/links/copy-button';

export function InstallCode({ origin }: { origin: string }) {
  const code = `<script src="${origin.replace(/\/$/, '')}/t.js" async></script>`;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-3 text-xs">{code}</pre>
        <CopyButton text={code} />
      </div>
      <div>
        <h3 className="mb-1 font-medium">설치 방법 (카페24 스마트디자인)</h3>
        <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>
            <b className="text-foreground">PC 스킨</b>: 디자인 편집에서 <code>/layout/basic/layout.html</code> 과{' '}
            <code>/layout/basic/main.html</code> 의 <code>&lt;/head&gt;</code> 바로 위에 위 코드를 붙여 넣습니다.
          </li>
          <li>
            <b className="text-foreground">모바일 스킨</b>도 동일하게 각 레이아웃 파일의 <code>&lt;/head&gt;</code> 바로 위에 넣습니다.
            모바일 레이아웃 파일 경로는 스킨마다 다를 수 있으니 스킨의 공통 레이아웃(헤더) 파일을 확인하세요.
          </li>
          <li>저장 후 &quot;적용&quot;(반영)까지 완료해야 실제 쇼핑몰에 나타납니다.</li>
        </ol>
      </div>
      <div>
        <h3 className="mb-1 font-medium">반영 확인</h3>
        <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>쇼핑몰(PC, 모바일 각각)에 접속해 몇 페이지를 둘러봅니다.</li>
          <li>데이터 수집 로그에서 <code>page_view</code> 이벤트가 들어왔는지 확인합니다.</li>
          <li>
            주소 끝에 <code>?cdn_debug=1</code> 을 붙여 접속하면 브라우저 콘솔(개발자 도구)에서 전송 상태를 볼 수 있습니다.
          </li>
        </ol>
      </div>
    </div>
  );
}
