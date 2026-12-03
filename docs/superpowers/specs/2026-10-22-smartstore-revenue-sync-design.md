# 스마트스토어 매출 연동 설계

- 작성일: 2026-10-22
- 대상: 참든 네이버 스마트스토어 (네이버 커머스 API)
- 상위 문서: `2026-10-14-charmden-log-analytics-design.md`
- 상태: 구현 완료 (운영 프록시 설정 대기)

## 1. 목표

홈 대시보드에서 자사몰(카페24)과 스마트스토어의 **매출과 주문을 합산**해서 본다. 합계, 몰별 매출, 일별 추이를 보여준다.

### 범위에서 제외
- 정산 내역과 수수료(`pay-settle`)
- 스마트스토어 전용 화면(주문 목록, 취소·반품 현황)
- 추적 링크나 캠페인과 스마트스토어 주문 연결
- 스마트스토어 상품 순위
- 주문 처리 API(발주, 발송, 클레임 처리 등). 조회 API만 쓴다.

## 2. 결정 사항 요약

| 항목 | 결정 |
|---|---|
| 연동 API | 네이버 커머스 API `pay-order/seller` 조회 API (`last-changed-statuses`, `product-orders/query`, `product-orders`) |
| 호출 IP | 커머스 API는 등록한 IP에서만 호출된다(미등록 IP는 `403 GW.IP_NOT_ALLOWED`). Vercel은 나가는 IP가 고정되지 않으므로 **네이버 호출만 고정 IP 프록시(`NAVER_PROXY_URL`)를 거친다.** 프록시 IP를 커머스API센터에 등록한다. 프록시를 직접 띄운 서버로 할지 프록시 서비스로 할지는 구현 단계에서 정한다. |
| 동기화 시점 | 대시보드를 열 때 마지막 동기화가 10분 넘게 지났으면 실행, 그리고 매일 Cron 1회(Vercel Hobby Cron은 하루 1회 제한) |
| 매출 기준 | **자사몰과 같은 기준.** 결제일 기준 최초 결제금액 + 배송비. 나중에 취소·반품돼도 빼지 않는다. |
| 주문 수 | 주문번호(`order_id`) 개수 |
| 대시보드 표시 | 몰 선택 필터 `전체 / 자사몰 / 스마트스토어`. 매출·주문과 일별 추이만 몰별로 바뀌고, 나머지는 자사몰 기준 |
| 개인정보 | 주문자·수령인 정보와 원본 JSON은 저장하지 않는다 |
| 보관 | 스마트스토어 주문 행은 계속 보관한다(데이터가 적다) |

## 3. 사전 확인 결과 (2026-10-22)

- 인증: `client_id`와 `client_secret`으로 `bcrypt(client_id + "_" + timestamp, client_secret)`를 만들고 base64로 인코딩해서 `POST /external/v1/oauth2/token`(`grant_type=client_credentials`, `type=SELF`)을 호출한다. 토큰 유효시간은 약 3시간이다.
- 등록한 IP(`222.232.81.189`, 개발 PC)에서 토큰 발급과 조회가 성공했다. 최근 24시간 동안 상태가 바뀐 상품주문은 124건이었다(`PAYED`, `DISPATCHED`, `PURCHASE_DECIDED`, `CLAIM_COMPLETED`).
- 결제일 기준 기간 조회(`GET /v1/pay-order/seller/product-orders?rangeType=PAYED_DATETIME`)가 동작한다. 응답은 `contents`와 `pagination(hasNext)` 구조다.
- 금액 확인: 상품주문 `totalPaymentAmount` 30,500 + `deliveryFeeAmount` 3,000 = 주문의 `generalPaymentAmount` 33,500으로 일치했다.
- 취소 주문은 `productOrderStatus=CANCELED`이고 `remainPaymentAmount=0`이며, `initialPaymentAmount`는 원래 금액 그대로 남는다.

## 4. 전체 구조

```
[대시보드 요청 /]                 [Vercel Cron 매일 KST 03:00]
   │ 마지막 동기화 10분 초과?           │
   ▼                                  ▼
  syncSmartstore()  ─── 시간 제한 있음(대시보드) / 없음(Cron)
   │  모든 네이버 호출은 NAVER_PROXY_URL 경유
   ▼
  [고정 IP 프록시] ──▶ api.commerce.naver.com
   │
   ▼
  Postgres: smartstore_product_orders, sync_state
   │
   ▼
  대시보드 쿼리 (자사몰 events + 스마트스토어 테이블 합산)
```

### 모듈 구성
- `src/lib/naver/client.ts`: 토큰 발급, 프록시를 거치는 fetch, 재시도. 다른 모듈은 HTTP 세부를 모른다.
- `src/lib/naver/map.ts`: API 응답의 상품주문을 DB 행으로 바꾸는 순수 함수. 개인정보 필드를 버린다.
- `src/lib/naver/sync.ts`: 커서 기반 증분 동기화와 동시 실행 방지.
- `src/lib/naver/backfill.ts` + `scripts/naver-backfill.ts`: 결제일 기준 과거 데이터 가져오기.
- `src/lib/queries/dashboard.ts`: 몰 필터(`store`)를 받아 매출·주문과 일별 추이를 계산한다.

## 5. 데이터 모델

### smartstore_product_orders (상품주문 1건당 1행)
- `product_order_id` text PK, `order_id` text not null
- `payment_date` timestamptz (매출 기준일), `order_date` timestamptz
- `status` text (`productOrderStatus`), `claim_type` text, `claim_status` text
- `product_id` text, `product_name` text, `quantity` int
- `payment_amount` numeric(14,2) (`initialPaymentAmount`)
- `delivery_fee` numeric(14,2) (`deliveryFeeAmount`)
- `remain_payment_amount` numeric(14,2) (`remainPaymentAmount`, 지금은 쓰지 않고 저장만 한다)
- `inflow_path` text (예: `네이버플러스스토어검색>광고`)
- `last_changed_at` timestamptz, `synced_at` timestamptz not null default now()
- 인덱스: `(payment_date)`, `(order_id)`
- 저장하지 않는 것: 주문자 ID·이름·전화번호, 배송지·회수지 주소, 송장번호, 원본 응답 JSON

### sync_state (작업별 상태)
- `key` text PK (예: `smartstore`)
- `cursor` timestamptz: 다음 증분 조회의 시작 시각
- `last_run_at`, `last_success_at` timestamptz
- `last_error` text
- `locked_until` timestamptz: 동시 실행 방지용. 실행을 시작할 때 조건부 UPDATE로 잡고, 끝나면 푼다. 함수가 비정상 종료돼도 시간이 지나면 풀린다.

`daily_stats` 집계 테이블은 바꾸지 않는다. 스마트스토어 데이터는 하루 수십~수백 행이라 원본 테이블에서 바로 계산한다.

## 6. 동기화

### 증분 동기화 `syncSmartstore({ deadlineMs? })`
1. `sync_state`에서 잠금을 잡는다. 이미 잠겨 있으면 아무것도 하지 않고 끝낸다.
2. 토큰을 발급받는다.
3. `lastChangedFrom = cursor - 5분`부터 현재까지를 **24시간 단위 구간**으로 나눈다. 각 구간에서 `GET /v1/pay-order/seller/product-orders/last-changed-statuses`를 호출하고, 응답의 `more`(다음 조회 시작점)를 따라 끝까지 가져온다.
4. 모은 `productOrderId`를 300개씩 묶어 `POST /v1/pay-order/seller/product-orders/query`로 상세를 가져온다. 매핑한 뒤 `product_order_id` 기준으로 upsert한다.
5. 구간 하나를 끝낼 때마다 커서를 그 구간의 끝으로 옮긴다. 마감 시간(`deadlineMs`)이 다가오면 다음 구간을 시작하지 않고 정상 종료한다. 남은 구간은 다음 실행이 이어서 처리한다.
6. `last_success_at`을 기록하고 `last_error`를 비운 뒤 잠금을 푼다. 실패하면 커서를 옮기지 않고 `last_error`를 기록한 뒤 잠금을 푼다.
- 커서가 비어 있으면(첫 실행) 현재 시각 - 24시간부터 시작한다. 그보다 이전 데이터는 백필로 채운다.

### 실행 시점
- **대시보드 진입**: `last_run_at`이 10분보다 오래됐으면 실행하고 최대 4초까지 기다린다. 마감 시간을 넘기면 기다리지 않고 기존 데이터로 화면을 보여준다.
- **Cron**: `vercel.json`에 KST 03:00 스케줄을 추가한다(`/api/cron/smartstore`, `CRON_SECRET`으로 보호). 기존 rollup과 같은 방식이다. 마감 시간은 함수 최대 실행 시간 안에서 넉넉히 둔다.
- `NAVER_ID`나 `NAVER_SECRET`이 없으면 동기화를 건너뛴다. 로컬 개발과 테스트 환경이 그대로 동작해야 한다.

### 백필
- `npm run naver:backfill -- --from 2026-07-01 [--to 2026-10-22]`
- `GET /v1/pay-order/seller/product-orders`를 `rangeType=PAYED_DATETIME`으로 하루씩 호출한다. 페이지를 끝까지 넘기고 같은 매핑 함수로 upsert한다.
- 백필은 커서를 바꾸지 않는다. 같은 기간을 다시 실행해도 결과가 같다(멱등).
- 등록된 IP의 PC에서 `npx tsx --env-file=.env.production.local`로 실행할 수 있다. 이때는 `NAVER_PROXY_URL`이 없어도 직접 호출한다.

### 네이버 호출 공통
- `NAVER_PROXY_URL`이 있으면 모든 요청을 그 HTTP 프록시로 보낸다(undici `ProxyAgent`). 없으면 직접 호출한다.
- 429와 5xx는 짧게 기다렸다가 최대 2번 다시 시도한다. 401이면 토큰을 다시 발급받고 1번 다시 시도한다.
- 토큰은 한 번 실행하는 동안 재사용한다.
- API 응답이나 오류 로그에 개인정보가 남지 않게, 오류 메시지는 상태 코드, 네이버 오류 코드, traceId만 기록한다.

## 7. 매출 계산

- 스마트스토어 매출 = 결제일(`payment_date`, KST)이 기간 안에 있는 상품주문의 `sum(payment_amount)` + **묶음배송(주문번호 + `packageNumber`)마다 한 번씩** `max(delivery_fee)`
  - `delivery_fee`는 `deliveryFeeAmount - deliveryDiscountAmount`다. 배송비 할인을 받은 주문은 0이 된다.
  - 묶음배송의 배송비는 같은 묶음의 상품주문마다 반복해서 붙어 있으므로 한 번만 센다.
- 스마트스토어 주문 수 = 같은 행의 `count(distinct order_id)`
- 상태와 관계없이 모두 포함한다(취소 포함). 자사몰 매출도 주문완료 시점 금액이고 취소를 빼지 않기 때문이다.
- 주문 단위 결제금액(`generalPaymentAmount` 등)은 쓰지 않는다. 네이버페이로 다른 판매자 상품과 함께 결제하면 그 금액까지 들어가기 때문이다.
- 검증(2026-10-22 실데이터 39건): 상품별 금액과 배송비를 단순히 더하면 배송비 할인과 묶음배송 배송비가 중복으로 들어가 2,006,100원이 나왔다. 위 규칙으로 계산하면 1,979,100원이고, 주문 단위 금액보다 커지는 주문은 0건이었다.

## 8. 대시보드

- 기간 필터 옆에 몰 선택 `전체 / 자사몰 / 스마트스토어`를 둔다. URL 쿼리는 `store=all|cafe24|smartstore`이고 기본값은 `all`이다. 기간과 첫·마지막 유입 토글을 바꿀 때도 유지한다.
- **매출·주문 카드**: 선택한 몰 기준으로 계산한다. 직전 기간 대비 증감도 같은 기준이다. `전체`일 때는 카드 아래에 "자사몰 ○○ · 스마트스토어 ○○" 내역을 작게 표시한다.
- **일별 매출·주문 추이**: `전체`일 때 매출 막대를 몰별 색으로 나눠 쌓고, 주문 선은 합계로 그린다. 몰 하나를 고르면 그 몰만 보여준다.
- **항상 자사몰 기준인 카드**: 구매전환율, 방문자, 세션, 페이지뷰, 구매 퍼널, 채널별 성과, 인앱 비중, 인기 상품, 캠페인·추적 링크, 기기·지역. 몰 필터가 `전체`나 `스마트스토어`일 때 이 카드들에 "자사몰 기준" 표시를 붙인다.
- 화면 오른쪽 위에 "스마트스토어 동기화: HH:mm"를 작게 표시한다. 마지막 실행이 실패했으면 경고 아이콘을 띄우고 오류 내용을 툴팁으로 보여준다. 연동하지 않은 환경(환경변수 없음)에서는 표시하지 않는다.
- "데이터가 없습니다" 안내는 지금처럼 자사몰 수집 데이터 기준으로 판단한다.

## 9. 환경변수

| 이름 | 설명 |
|---|---|
| `NAVER_ID` | 커머스 API 애플리케이션 ID (이미 `.env.production.local`에 있음) |
| `NAVER_SECRET` | 커머스 API 애플리케이션 시크릿 (이미 있음) |
| `NAVER_PROXY_URL` | 고정 IP HTTP 프록시 주소 (예: `http://user:pass@host:port`). 운영(Vercel)에서는 필수, 등록된 IP의 PC에서는 생략할 수 있다. |

- `.env.example`에 세 항목을 설명과 함께 추가한다.
- Vercel 프로젝트 환경변수에도 세 항목을 등록한다.

## 10. 오류 처리

- 동기화가 실패해도 대시보드는 항상 연다. 기존 데이터로 보여주고, 오류는 `sync_state.last_error`에 남긴다.
- 잠금 때문에 동기화를 건너뛰는 것은 오류가 아니다.
- Cron 엔드포인트는 실패하면 500으로 응답해서 Vercel 로그에 남게 한다.

## 11. 테스트

- **매핑(`map.ts`)**: 실제 응답 구조에서 개인정보를 지운 테스트 데이터로 확인한다. 금액·날짜·상태 필드가 맞게 들어가는지, 개인정보 필드가 결과에 없는지 본다.
- **클라이언트**: 서명 생성(고정 timestamp로 bcrypt 검증), 401 재발급, 429 재시도, 프록시 설정 여부.
- **동기화**: fetch를 가짜로 바꿔서 확인한다. 커서 이동, 24시간 구간 나누기, `more` 따라가기, 300개 묶음 조회, 실패 시 커서 유지, 잠금으로 동시 실행 방지, 마감 시간 도달 시 정상 종료, 환경변수 없을 때 건너뛰기.
- **대시보드 쿼리**: 기존 PGlite 테스트 데이터에 스마트스토어 행을 추가해서 몰별·합산 매출과 주문, KST 날짜 경계, 직전 기간 비교를 확인한다.
- **실데이터 확인**: 백필을 실행한 뒤, 스마트스토어 판매자센터의 같은 기간 결제금액·주문 수와 맞춰 본다.

## 12. 구현 순서 (계획 단계에서 세분화)

1. 스키마(`smartstore_product_orders`, `sync_state`)와 마이그레이션
2. 네이버 클라이언트(토큰, 프록시, 재시도)와 매핑 함수
3. 증분 동기화와 백필 스크립트 → 개발 PC에서 실데이터로 백필하고 금액 검증
4. 대시보드 쿼리의 몰 필터와 합산
5. 대시보드 화면(몰 선택, 카드 내역, 쌓은 막대, 자사몰 기준 표시, 동기화 시각)
6. 대시보드 진입 시 동기화와 Cron 엔드포인트
7. 프록시 준비, IP 등록, Vercel 환경변수 등록, 운영 확인
