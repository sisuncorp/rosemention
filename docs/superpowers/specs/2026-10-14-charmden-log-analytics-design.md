# 참든 로그 분석 시스템 설계

- 작성일: 2026-10-14
- 대상 사이트: https://www.charmden.com (카페24, PC는 `www.charmden.com`, 모바일은 `m.charmden.com`)
- 상태: 설계 확정, 구현 계획 작성 전

## 1. 목표

1. 카페24 쇼핑몰에 직접 만든 수집 스크립트(tracker.js)를 심어 방문, 페이지, 유입, 환경, 커머스 이벤트를 수집한다.
2. **유입 경로를 정확하게 잡는다.** 특히 GA에서 Direct로 잡히던 인앱 브라우저(카카오톡, 인스타그램 등) 유입과, 리다이렉트 과정에서 UTM이 사라진 유입을 구분해 낸다.
3. 관리자 웹에서 로그인한 다음 **홈 대시보드(매출·퍼널 중심 차트)**, **데이터 수집 로그(원본 테이블)**, **추적 링크(관리)**를 사용한다.

### 범위에서 제외 (1차)
- 행동 이벤트: 클릭, 외부 링크와 상담 버튼, 사이트 내 검색어, 회원가입, 로그인 여부, 회원 ID, 자바스크립트 오류
- 스크롤 이벤트
- 페이지 로딩 속도, 화면 해상도, 브라우저 언어, 검색엔진 검색어
- 여러 사이트 지원, 관리자 권한 등급 구분

## 2. 결정 사항 요약

| 항목 | 결정 |
|---|---|
| 개발과 테스트 환경 | Vercel(무료 Hobby) + Supabase(무료) |
| 운영 환경 | 나중에 결정. Vercel Pro와 Supabase Pro, 또는 네이버 클라우드로 옮기는 안을 열어 둔다. |
| 이식성 원칙 | 표준 Next.js와 일반 Postgres만 사용한다. Supabase 전용 기능(Auth, RLS API 등)은 쓰지 않는다. |
| 사이트 수 | 1개 (charmden.com) |
| 트래픽 | 하루 방문자 수천 명. 하루 이벤트 약 5~9만 건으로 예상 |
| 관리자 | 여러 명. 모든 관리자가 같은 권한을 갖고, 관리자가 다른 관리자 계정을 추가·삭제한다. |
| 원본 로그 보관 | 90일. 일별 집계는 계속 보관한다. |
| 대시보드 배치 | B안(매출·퍼널 중심) |
| 추적 링크 | 1차 범위에 포함. 이동할 도메인 허용 목록, 관리자만 생성 가능, 봇 필터를 적용한다. |

## 3. 전체 구조

```
[카페24 PC·모바일 스킨 공통 헤더]
  <script src="https://{앱도메인}/t.js" async></script>
        │ 이벤트를 모아서 전송 (sendBeacon / fetch keepalive, text/plain)
        ▼
Next.js (App Router, TypeScript) — Vercel
  공개 엔드포인트
    /t.js            수집 스크립트 (정적 파일, 캐시)
    /api/collect     이벤트 수신 → 검증 → 봇 필터 → 정리·채널 판별 → 저장
    /r/[code]        추적 링크 → 클릭 기록 → 302 리다이렉트
  관리자 화면 (세션 필수)
    /login, / (대시보드), /logs, /links, /settings
  Cron (매일 1회)
    /api/cron/rollup 어제 데이터를 daily_stats로 집계, 90일 지난 events 삭제
        │
        ▼
Postgres (Supabase를 DB 용도로만 사용) — Drizzle ORM과 마이그레이션
```

### 기술 스택
- Next.js(App Router) + TypeScript
- Drizzle ORM과 drizzle-kit 마이그레이션
- 검증은 Zod
- UI는 Tailwind CSS와 shadcn/ui, 차트는 Recharts, 테이블은 TanStack Table(서버 페이지네이션)
- User-Agent 분석은 `ua-parser-js`. 인앱 브라우저와 봇 판별은 자체 규칙 모듈로 만든다.
- 비밀번호 해시는 argon2id(또는 bcrypt)
- tracker.js는 의존성 없는 순수 JS로 만들고, 빌드 후 10KB 이하를 목표로 한다.

## 4. 수집 항목 (확정)

| 구분 | 항목 |
|---|---|
| 방문자·세션 | 익명 방문자 ID, 세션 ID와 시작·종료 시각, 신규·재방문 여부, 누적 방문 횟수 |
| 페이지 | 페이지뷰(URL, 경로, 제목), 페이지 종류 자동 분류, 체류시간(화면을 실제로 본 시간), 이동 경로(이전 페이지) |
| 유입 | referrer, UTM 5종, 광고 클릭 ID(gclid, fbclid, NaPm, ttclid 등), 인앱 브라우저 판별, 랜딩 페이지, 첫 유입과 마지막 유입, 추적 링크 클릭 |
| 환경 | 기기 종류, OS와 버전, 브라우저와 버전, 국가와 시·도(Vercel geo 헤더). IP는 원본을 저장하지 않고 해시만 저장한다. |
| 커머스 | 상품목록·카테고리 조회, 상품상세 조회, 장바구니 담기, 주문서 진입, 주문완료 |

## 5. 데이터 모델

### events (원본 이벤트)
- `id` bigserial PK, `received_at` timestamptz(서버 시각), `occurred_at` timestamptz(브라우저 시각)
- `event_type`: `page_view` | `page_leave` | `product_list_view` | `product_view` | `add_to_cart` | `begin_checkout` | `purchase`
- `visitor_id`, `session_id`, `is_new_visitor` bool, `visit_count` int
- `url`, `path`, `title`, `page_type`, `prev_path`, `engaged_ms` int(`page_leave` 이벤트에만 값이 있음)
- `referrer`, `referrer_host`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `click_ids` jsonb, `inapp` text, `link_click_id` uuid, `channel` text(계산값)
- `device_type`, `os`, `os_version`, `browser`, `browser_version`, `user_agent`, `country`, `region`, `ip_hash`
- `props` jsonb: 커머스 정보(`product_no`, `product_name`, `price`, `quantity`, `options`, `cate_no`, `order_id`, `revenue`, `items[]`)
- 인덱스: `(received_at desc)`, `(event_type, received_at)`, `(session_id)`, `(visitor_id)`, `(channel, received_at)`. 주문번호 중복을 막기 위해 `purchase` 이벤트의 `(props->>'order_id')`에 부분 유니크 인덱스를 둔다.

### sessions
- `session_id` PK, `visitor_id`, `started_at`, `last_seen_at`, `landing_path`
- 유입 정보: `channel`, `source`, `medium`, `campaign`, `inapp`, `click_ids`, `link_click_id`, `referrer_host`
- `pageviews` int, `is_new_visitor` bool, `has_purchase` bool, `revenue` numeric
- 수집 요청을 처리할 때 upsert로 갱신한다.

### visitors
- `visitor_id` PK, `first_seen_at`, `last_seen_at`, `visit_count`
- 첫 유입 정보: `first_channel`, `first_source`, `first_medium`, `first_campaign`, `first_inapp`, `first_link_click_id`

### links와 link_clicks
- `links`: `id`, `code`(고유, 6자 이상), `name`, `destination_url`, `channel`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `created_by`, `created_at`, `archived_at`
- `link_clicks`: `id` uuid(= `_lid`), `link_id`, `clicked_at`, `ip_hash`, `user_agent`, `device_type`, `inapp`, `referrer`, `is_bot`

### admins와 admin_sessions
- `admins`: `id`, `username`(고유), `name`, `password_hash`, `failed_login_count`, `locked_until`, `last_login_at`, `created_at`
- `admin_sessions`: `id`, `token_hash`, `admin_id`, `expires_at`, `created_at`

### daily_stats
- `date`, `dimension`(`all` | `channel` | `page_type` | `device_type` | `inapp` | `region` | `campaign` | `link` | `product`), `key`
- `visitors`, `sessions`, `pageviews`, `product_views`, `add_to_carts`, `checkouts`, `orders`, `revenue`
- PK는 `(date, dimension, key)`
- 대시보드는 어제까지의 데이터를 daily_stats에서, 오늘 데이터를 events와 sessions에서 바로 계산해서 합친다.

## 6. 수집 스크립트 (tracker.js)

### 설치
- 카페24 **PC 스킨과 모바일 스킨 양쪽**의 공통 헤더에 한 줄을 넣는다. 사이트를 확인한 결과 GA4 설정이 PC 스킨에만 있었으므로, 양쪽 스킨에 모두 넣는 것이 필수다.
- 관리자 설정 화면에서 설치 코드를 복사할 수 있게 한다.

### 식별자
- 방문자 ID는 `cdn_vid`(UUID)로, 쿠키(`domain=.charmden.com`, 2년, `SameSite=Lax`, `Secure`)와 localStorage에 같이 저장한다. 둘 중 하나가 지워져도 다른 쪽에서 복원한다.
- 세션 ID는 `cdn_sid`다. 30분 동안 활동이 없거나, 새로운 Direct가 아닌 유입 파라미터(UTM, 클릭 ID, `_lid`)를 달고 들어오면 새 세션을 만든다.
- 첫 유입과 마지막 유입 정보는 쿠키와 localStorage에 같이 저장한다.

### 페이지 종류 규칙
| page_type | 경로 규칙 |
|---|---|
| main | `/`, `/index.html` |
| category | `/product/list.html`, `/category/...` |
| product | `/product/detail.html`, `/product/{이름}/{번호}/...` |
| cart | `/order/basket.html` |
| checkout | `/order/orderform.html` |
| order_complete | `/order/order_result.html` |
| join | `/member/join...` |
| login | `/member/login...` |
| board | `/board/...` |
| other | 위에 해당하지 않는 경로 |

### 이벤트 발생 조건
- `page_view`: 페이지를 불러올 때
- `page_leave`: `visibilitychange`(hidden) 또는 `pagehide` 시점. 화면이 보이는 동안만 센 시간(`engaged_ms`)을 담는다.
- `product_list_view`: category 페이지에서 `cate_no`를 담는다.
- `product_view`: product 페이지에서 상품 정보를 읽는다. 1순위는 전역 변수 `iProductNo`, `product_name`, `product_price`이고, 2순위는 메타 태그 `product:price:amount`와 `og:title`이다. (2026-10-14 상품 45번 페이지에서 확인함)
- `add_to_cart`: 카페24 장바구니 담기 요청(XHR/fetch)을 감지하거나, 담기 버튼 클릭을 감지한다. **구현 단계에서 실제 요청 형태를 확인해야 한다.**
- `begin_checkout`: checkout 페이지를 불러올 때
- `purchase`: order_complete 페이지에서 카페24 주문완료 외부 스크립트 변수(`EC_FRONT_EXTERNAL_SCRIPT_VARIABLE_DATA` 계열)로 주문번호, 결제금액, 주문상품을 읽는다. 같은 주문번호는 브라우저(localStorage)와 서버(유니크 인덱스) 양쪽에서 막는다. **구현 단계에서 테스트 주문으로 변수 구조를 확인해야 한다.**

### 전송
- 이벤트를 큐에 모아 두었다가, 2초가 지나거나 10건이 쌓이거나 페이지를 떠날 때 `navigator.sendBeacon`으로 보낸다. sendBeacon을 쓸 수 없으면 `fetch(..., {keepalive:true})`로 보낸다.
- Content-Type은 `text/plain`이다. 브라우저의 CORS 사전 확인 요청을 피하기 위해서다.
- 모든 코드를 try/catch로 감싸서, 오류가 나도 쇼핑몰 동작에 영향이 없게 한다.
- 입력폼 값, 결제정보, 비밀번호 필드는 읽지 않는다.

## 7. 유입 판별 (서버의 `channel` 계산)

위에서부터 처음 맞는 규칙을 적용한다.

1. `_lid`가 있으면 → 그 추적 링크에 지정한 채널
2. `utm_source`나 `utm_medium`이 있으면 → 정규화한 source/medium 규칙 표로 채널을 정한다. (예: `instagram`/`ig`는 Instagram, `kakao`는 카카오톡, `naver` + `cpc`는 네이버 광고)
3. 광고 클릭 ID: `gclid`는 Google Ads, `fbclid`는 Meta, `NaPm`은 네이버 광고, `ttclid`는 TikTok Ads
4. referrer 도메인: 네이버(검색, 블로그, 카페, 쇼핑을 하위 구분), 구글, 다음, 빙, 인스타그램, 페이스북, 유튜브, 카카오(카카오톡, 카카오스토리), 밴드 등
5. 인앱 브라우저 UA: `KAKAOTALK`, `Instagram`, `FBAN`/`FBAV`, `NAVER(inapp`, `Line/`, `DaumApps`, `BAND/`, TikTok(`musical_ly`, `BytedanceWebview`) → 예: `카카오톡(인앱)`
6. **무시할 referrer**는 유입으로 보지 않는다(마지막 유입을 덮어쓰지 않는다): `charmden.com` 계열, `*.cafe24.com`, PG사와 간편결제 도메인(이니시스, KCP, 토스페이먼츠, 나이스페이, 카카오페이, 네이버페이, 페이코 등)
7. 그 외 → `Direct`

- 첫 유입은 한 번 정하면 바꾸지 않는다. 마지막 유입은 Direct가 아닌 새 유입이 들어왔을 때만 바꾼다.
- 원본 필드를 모두 보관하므로, 규칙을 바꾸면 재분류 스크립트로 과거 데이터에도 다시 적용할 수 있다.
- 규칙 표(source 정규화, referrer 도메인, 인앱 UA, 무시 목록, 봇 UA)는 순수 함수와 데이터 파일로 분리해서 단위 테스트한다.

## 8. 추적 링크 `/r/[code]`

1. code로 링크를 찾는다. 없거나 보관된 링크면 쇼핑몰 메인으로 302 리다이렉트한다.
2. 봇인지 판별한다. HEAD 요청과 `kakaotalk-scrap`, `facebookexternalhit`, `Yeti`, `Googlebot`, `Twitterbot`, `Slackbot` 등은 `is_bot=true`로 기록하고 클릭 수에서 뺀다.
3. `link_clicks`에 기록하고 `_lid`(uuid)를 만든다.
4. `destination_url`의 호스트가 허용 목록(`charmden.com`, `www.charmden.com`, `m.charmden.com`)에 있는지 **다시** 확인한다. 저장할 때도 한 번 확인한다.
5. UTM과 `_lid`를 붙여서 302로 보낸다. 응답 헤더는 `Cache-Control: no-store`, `Referrer-Policy: no-referrer-when-downgrade`로 한다.

링크는 로그인한 관리자만 만들고, 수정하고, 보관할 수 있다.

## 9. 수집 API `/api/collect`

- POST 요청만 받는다. 본문은 최대 64KB, 한 번에 최대 50개 이벤트까지 받는다.
- `Origin`이나 `Referer`가 허용 도메인이 아니면 거부한다.
- Zod 스키마에 맞지 않는 이벤트는 그 이벤트만 버린다(부분 수용).
- 봇 UA는 저장하지 않는다.
- IP는 `sha256(ip + 매일 바뀌는 salt)`로 해시한다. 지역은 `x-vercel-ip-country`와 `x-vercel-ip-country-region` 헤더에서 읽는다.
- 처리 순서: 이벤트 정리와 채널 계산 → events에 insert → sessions와 visitors를 upsert. 한 트랜잭션으로 처리한다.
- 응답은 항상 빠른 `204`로 한다. 클라이언트는 응답에 따라 다르게 동작하지 않는다.
- 같은 IP 해시로 분당 요청 수가 지나치게 많으면 거부한다. 1차는 메모리 기반으로 제한하고, 운영할 때 보강한다.

## 10. 관리자 화면

### 공통
- 왼쪽 사이드바 메뉴: **홈 대시보드 / 데이터 수집 로그 / 추적 링크**
- 오른쪽 위 계정 메뉴: 관리자 설정, 로그아웃
- 로그인하지 않은 상태에서 관리자 화면에 들어오면 `/login`으로 보낸다. 미들웨어에서 세션을 확인한다.

### 로그인 `/login`
- 아이디와 비밀번호를 입력한다. 같은 계정으로 5번 실패하면 10분 동안 잠근다.
- 세션은 httpOnly, Secure, SameSite=Lax 쿠키로 7일 유지한다. 토큰은 해시해서 DB에 저장한다.
- 첫 관리자 계정은 `npm run admin:create` 명령으로 만든다.

### 홈 대시보드 `/` — B안(매출·퍼널 중심)
- 상단 기간 필터: 오늘 / 7일 / 30일 / 직접 선택
- 1행 숫자 카드: 매출, 주문, 구매전환율, 방문자, 세션, 페이지뷰. 직전 같은 길이 기간과 비교한 증감도 보여준다.
- 2행: 일별 매출·주문 추이(선과 막대, 넓게) + 구매 퍼널(상품조회 → 장바구니 → 주문서 → 주문완료, 단계별 이탈률)
- 3행: 채널별 성과 표(채널, 세션, 주문, 매출, 전환율, 넓게) + 인앱 브라우저 비중
  - 첫 유입 기준과 마지막 유입 기준을 바꾸는 토글이 있다.
  - 행을 누르면 그 채널 조건이 걸린 `/logs`로 이동한다.
- 4행: 인기 상품 TOP 10, 캠페인·추적링크 TOP, 기기·지역
- 구매전환율 = 주문이 있는 세션 수 ÷ 전체 세션 수

### 데이터 수집 로그 `/logs`
- 필터: 기간, 이벤트 종류, 채널, 페이지 종류, 기기, 인앱. 검색: URL, 방문자 ID, 주문번호
- 필터 상태를 URL 쿼리에 반영해서, 대시보드에서 넘어올 때나 링크를 공유할 때 그대로 열리게 한다.
- 컬럼: 시각, 이벤트, 페이지 종류, 채널, 인앱, 기기, 방문자 ID(축약)
- 서버에서 페이지를 나눈다. 50행 단위, 최신순, 커서 방식이다.
- 행을 누르면 상세 패널이 열린다. 모든 필드와 props JSON을 보여주고, "이 방문자의 세션 타임라인"으로 이동할 수 있다.
- CSV 내보내기는 현재 필터를 기준으로 하고 최대 10만 행까지다.

### 추적 링크 `/links`
- 목록 컬럼: 이름, 짧은 링크(복사 버튼), 채널, 캠페인, 클릭 수(봇 제외), 주문 수, 매출(마지막 유입 기준), 수정·보관
- 새 링크 만들기: 이름, 이동할 주소(허용 도메인만), 채널 선택, utm_campaign과 utm_content(선택). code는 자동으로 만들고 직접 지정할 수도 있다.
- 저장하면 짧은 링크와 최종 UTM 주소를 미리보기로 보여준다.
- 보관된 링크 보기를 따로 둔다.

### 관리자 설정 `/settings`
- 관리자 목록, 추가(아이디, 이름, 임시 비밀번호), 삭제(자기 자신은 삭제 불가), 내 비밀번호 변경
- 설치 코드 복사(PC와 모바일 스킨에 넣는 방법 안내 포함)

## 11. 집계와 보관 (Cron)

- 매일 KST 03:00에 실행한다.
  - 전날 데이터를 `daily_stats`에 집계한다. 같은 날짜를 다시 실행해도 결과가 같다(멱등).
  - `received_at`이 90일보다 오래된 events와 link_clicks를 삭제한다.
- Cron 엔드포인트는 `CRON_SECRET` 헤더로 보호한다.

## 12. 오류 처리

- **tracker**: 모든 동작을 예외 처리하고, 전송에 실패해도 다시 보내지 않는다(유실 허용). 콘솔에 오류를 출력하지 않는다(debug 모드 제외).
- **collect**: 이벤트 하나가 형식에 맞지 않으면 그 이벤트만 버린다. DB 오류가 나면 서버 로그를 남기고 204로 응답한다.
- **/r**: DB 오류가 나도 **반드시 리다이렉트한다.** 기록에 실패해도 사용자 이동이 우선이다.
- **관리자 화면**: 서버 오류가 나면 오류 화면과 다시 시도 버튼을 보여준다.

## 13. 테스트

- 단위 테스트(Vitest): 채널 판별 규칙, 인앱과 봇 UA 판별, 페이지 종류 분류, URL 파라미터 파싱, 링크 허용 도메인 검사, 비밀번호 잠금 로직
- 통합 테스트: `/api/collect`(정상, 형식 오류, Origin 거부, 중복 주문), `/r/[code]`(정상, 봇, 보관된 링크, 허용되지 않은 도메인), 집계 Cron의 멱등성
- tracker 테스트: jsdom에서 식별자 생성과 복원, 세션 만료, 첫·마지막 유입 저장, 이벤트 큐와 전송
- 실사이트 확인: Vercel Preview 주소를 카페24 테스트 스킨(또는 실제 스킨)에 심고 확인한다. PC, 모바일, 카카오톡 인앱, 인스타그램 인앱으로 직접 들어가서 채널이 맞게 분류되는지 본다. 테스트 주문 1건으로 purchase 이벤트도 확인한다.

## 14. 구현 순서 (계획 단계에서 세분화)

1. 프로젝트 골격, DB 스키마와 마이그레이션, 관리자 로그인
2. 규칙 모듈(채널, UA, 페이지 종류)과 단위 테스트
3. `/api/collect`와 tracker.js(page_view, page_leave) → 데이터 수집 로그 화면. **여기까지가 처음으로 끝까지 연결되는 지점이다.**
4. 커머스 이벤트(실사이트 확인 포함)
5. 추적 링크(`/r`과 관리 화면)
6. 집계 Cron과 홈 대시보드
7. 관리자 설정, CSV 내보내기, 설치 안내

## 15. 운영 전 확인할 일 (현재 구현 범위 밖)

- Vercel Hobby 플랜은 약관상 비상업적 용도만 허용한다. 정식 운영 전에 Vercel Pro로 올리거나 다른 서버로 옮길지 결정해야 한다.
- Supabase 무료 플랜은 500MB라서 운영하면 1~2달 안에 찬다. Pro로 올리거나 옮길지 결정해야 한다.
- 쇼핑몰 개인정보 처리방침에 쿠키 기반 방문 분석 사실을 적을지 검토해야 한다.
