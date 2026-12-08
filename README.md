# 장미맨숀 로그 (rosamansion.com 분석)

참든 로그(UTM 폴더)를 복제한 별도 프로젝트다. 코드, DB, Vercel 프로젝트, 비밀값을 공유하지 않는다.
- 배포 주소: https://rosamansion-log.vercel.app (Vercel 프로젝트 이름 `rosamansion-log`)
- 회사별 값: `src/lib/brand.ts` (이름·도메인), `src/lib/products/catalog.ts` (자사몰↔스마트스토어 상품 매칭)
- 원 설계 문서: `docs/superpowers/specs/2026-10-14-charmden-log-analytics-design.md`

## 설정
```bash
npm install
cp .env.example .env.local   # DATABASE_URL을 비워 두면 로컬 PGlite(./.pglite)를 쓴다
npm run db:migrate           # 마이그레이션 적용 (postgres-js / PGlite 자동 선택)
npm run admin:create -- <아이디> <이름> <비밀번호>
npm run dev                  # http://localhost:3000
```

## 스크립트
- `npm test` Vitest (인메모리 PGlite)
- `npm run typecheck`, `npm run build`
- `npm run db:generate` 스키마 변경 후 SQL 마이그레이션 생성 (`drizzle/`)

## Production deploy
- DB: `DATABASE_URL`은 Supabase **session pooler(5432)**, `DATABASE_INGEST_URL`은 **transaction pooler(6543)**를 쓰고 끝에 `?sslmode=require`를 붙인다
  (예: `postgres://user:pass@aws-0-xx.pooler.supabase.com:5432/postgres?sslmode=require`).
  관리자 화면은 쿼리를 동시에 보내므로 `DATABASE_URL`을 6543으로 바꾸면 페이지가 응답하지 않는다(`src/db/client.ts` 주석 참고).
  TLS는 URL로만 제어한다. 드라이버는 `max: 3, idle_timeout: 20, prepare: false`(pooler 호환)로 연결한다.
  프로덕션(`NODE_ENV=production`)에서 postgres URL이 아니면 PGlite로 폴백하지 않고 시작 시 에러를 던진다.
- 첫 사용 전에 프로덕션 DB에 마이그레이션과 관리자 생성을 한 번 실행한다:
  ```bash
  DATABASE_URL='postgres://...?sslmode=require' npm run db:migrate
  DATABASE_URL='postgres://...?sslmode=require' npm run admin:create -- <아이디> <이름> <비밀번호>
  ```
- 필수 환경변수 (프로덕션에서 누락되거나 `change-me`/`dev-ip-hash-secret`이면 접근 시 에러):
  `DATABASE_URL`, `IP_HASH_SECRET`, `CRON_SECRET`, `APP_ORIGIN`
  (비밀값 생성: `openssl rand -hex 32`).
- Vercel Hobby 플랜은 비상업 용도 전용이다. 상업 사이트(rosamansion.com) 분석에 쓰려면 Pro 이상이 필요하다.

## Known limitations
- `/api/collect`는 설계상 인증 없이 브라우저 이벤트를 받는다. 따라서 위조 이벤트가 들어올 수 있다.
  또한 네이버페이 주문은 `order_result` 페이지에 도달하지 않을 수 있어 구매 이벤트가 누락될 수 있다.
- `daily_stats`는 90일 초과 이력 보존용이며, 대시보드는 원본 데이터(최대 90일)를 직접 읽는다.
- 구매 매출을 확인하지 못한 주문은 revenue 없이(null) 저장되며 세션 매출에는 더해지지 않는다.
