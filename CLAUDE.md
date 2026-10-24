# claude-nav (Claude 도입 네비게이터) — Claude Code Rules

## Project Context
- 제품: Claude Enterprise 도입지원 웹앱. 클래스메소드코리아가 고객사에 유료로 배포하는 멀티테넌트 SaaS
- 스택: TypeScript · Next.js 16 (App Router) · PostgreSQL + pgvector · Prisma | 팀 규모: 혼자 | 배포: AWS (리전은 계약 시 지정, 특정 리전명 표기 금지 — 2026-10-16, 고객 계정은 AWS Japan 경유 발급)
- 작업 언어: 한국어로 응답할 것. 코드 식별자·커밋 메시지는 영어
- 컨텍스트 스냅샷: `.claude/ctx.json` (변수 희석 시 재읽을 것)
- 기획 결정의 단일 출처: `docs/PRD.md`. 기능을 추가·변경하기 전에 PRD의 "확인 필요" 표를 먼저 본다

## Response Guidelines
- 대용량 코드는 섹션별 분할 출력, 계속 여부 확인 후 진행
- 멀티스텝 작업은 단계별로 나누고 각 단계 완료 후 파일 저장
- 장기 작업 시 PROGRESS.md 실시간 업데이트

## Harness Rules
- 파일 삭제/이동 전 반드시 사용자 허가 요청
- 외부 서비스 호출 전 의도 명시
- Git 커밋은 사용자 명시 요청 시에만
- `.env*`는 읽지 않는다. 시크릿은 코드·문서·로그에 적지 않는다

## Domain Rules (이 제품 고유)
- **출처 없는 답변 금지**: 문의창구 AI 응답은 Anthropic 공식 문서 URL 또는 당사 검수 자산 ID를 반드시 인용한다. 인용할 수 없으면 "확인 필요"로 답하고 에스컬레이션한다
- **테넌트 격리**: 모든 DB 쿼리는 `tenant_id` 조건을 거친다. 공용 콘텐츠는 `tenant_id IS NULL`로만 공유한다
- **시효 정보 태깅**: 단가·한도·모델명이 들어간 콘텐츠는 `valid_from`/`superseded_by`를 둔다. `10_Claude영업`의 `_정정필요` 사태를 앱에서 재현하지 않는다
- **원본 자산은 읽기 전용**: `C:\Users\shin.buheon\Desktop\10_Claude영업\`의 답변서·덱은 앱이 사본으로 들여오되 원본을 수정·이동하지 않는다
- **고객 데이터 최소 수집**: 사용량 CSV·대화 로그는 고객사 opt-in 후에만, 보존 기간을 명시해 저장한다
- **서버 배포·고객 데이터 수령은 게이트 G1~G12 통과 뒤에만**: 지금 코드는 무인증·격리 꺼짐·로컬 파일 의존이라 서버에 올리면 안 된다. 기능보다 기반 공사(B1~B6, `docs/ARCHITECTURE.md` §8)가 먼저다 (2026-10-17, 유료 배포 사전 점검에서 인증 없음·`cm_operator` 고정 연결 확인)
- **DB는 `@/lib/tenancy`의 `db`·`runAs`로만 접근한다**(컨텍스트 밖이면 오류). 원시 `PrismaClient` import는 ESLint가 막고, 마이그레이션은 `npm run db:migrate`(소유자 역할)로만 실행한다. 앱 연결에 `app.role`을 넣지 않는다 (2026-10-18, B1: 연결 역할이 `cm_operator`로 고정돼 격리가 꺼져 있던 문제)
- **새 Server Action·페이지는 게이트 래퍼로만 만든다**: `act`/`defineAction`(역할 지정)·`definePage`, 공개는 `definePublic*`. 역할을 바꾸면 `tests/auth.test.ts`의 역할 표와 `docs/API.md`를 같이 고친다. Route Handler는 게이트 규칙을 정하기 전에는 만들지 않는다. 로컬 경로 입력은 개발 전용 플래그 뒤에만 둔다 (2026-10-18, B2)
- **DB를 읽는 코드는 페이지 함수(`definePage`) 안에서 호출하고, 아래 컴포넌트에는 props로 넘긴다.** 페이지 아래의 서버 컴포넌트는 `runAs` 컨텍스트 밖에서 렌더링되어 `db`를 쓰면 "테넌트 컨텍스트가 없습니다" 오류가 난다(조용히 빈 결과가 되지 않는 것이 의도) (2026-10-18, B3)
- **1분 넘게 걸리거나 외부 호출을 하는 일은 요청 안에서 직접 하지 않고 `enqueue`로 작업을 등록한다**(`src/lib/jobs`). 핸들러는 멱등으로, payload에는 id만 넣고 질문·이메일·키를 넣지 않는다. 새 작업 종류는 `types.ts`·`registry.ts`·`handlers.ts`에 같이 추가한다 (2026-10-18, B3)
- **AI 호출은 `callStructured`(`src/lib/ai/run.ts`)로만 한다.** Anthropic SDK·`ANTHROPIC_API_KEY`는 `providers/anthropic.ts` 밖에서 쓰지 않고, 모델 ID·단가·한도는 코드에 박지 않는다(어댑터 환경 변수·`model_prices`·`tenant_entitlements`). 고객 경로에는 다른 제공자로 넘어가는 폴백을 만들지 않는다 — 한도·장애는 FAQ 직반환·"확인 필요"로 끝낸다 (2026-10-18, B4)
- **파일·비밀·사전은 어댑터 뒤에만 둔다**: 업로드 원본은 `getStore()`(키는 `assetKey`), 고객 키는 `getSecrets()`, 마스킹 이름은 DB(`loadEntities`). `data/` 경로를 직접 읽고 쓰는 코드는 개발 어댑터 밖에 두지 않고, 임시 파일은 `os.tmpdir()` 안에서만 만든다. 마스킹 사전의 이름은 로그·감사 기록·오류 문구에 쓰지 않는다 (2026-10-18, B5)
- **로그는 `log`(`src/lib/log.ts`)로만 남긴다 — `console.*` 금지.** 허용 필드 목록의 키만 남고 나머지는 버려진다. 새 필드가 필요하면 목록에 추가하되 질문·답변·이메일·이름·키·고객사명처럼 개인정보를 담을 만한 이름은 넣지 않는다. 알림은 `createAlert`로 발신함에 넣고(요청 경로에서 직접 메일 발송 금지), 삭제처럼 되돌릴 수 없는 작업은 사람 승인 기록(DB 트리거가 강제)이 있는 요청만 실행한다. 새 공개 Route Handler는 만들지 않는다(`healthz`·`readyz`뿐, `tests/auth.test.ts`가 고정) (2026-10-18, B6)
- **마이그레이션은 expand → contract**: 한 릴리스에서 열·테이블 삭제, 이름·타입 변경을 하지 않는다(필요하면 `-- contract-approved: 이유`). 마이그레이션·분류 표·정책을 바꾸면 `npm run db:dryrun`을 돌린다. 이미지·운영 설정에 영향이 있는 변경(의존성·Dockerfile·환경 변수·작업이 import하는 모듈)은 `npm run deploy:verify`로 확인한다 — 작업자 이미지는 웹 전용 패키지(next·react 등)를 뺐으므로 `src/lib` 코드에서 이들을 import하지 않는다 (2026-10-18, B7)
- **고객 화면(`src/app/app/**`)의 문자열은 `src/lib/i18n/ko.ts` 사전에서만 가져온다**(`t()`·`translator()`), 운영자 콘솔은 한국어 고정. 고객 화면은 기존 RLS 위에서 동작해야 하며 테넌트를 가르는 새 질의 규칙을 화면에 쓰지 않는다. 사내 FAQ는 `publishTenantFaq`로만 게시한다(검수 큐 우회는 관리자 역할 + DB 트리거가 전제) (2026-10-23, S3)
- **검색·생성 코드는 `src/lib/answer/` 어댑터에만 둔다.** `src/lib/ask/ask.ts`는 캐시·직반환·수화·공통 인용 검증·저장만 하는 공통 파사드다. 새 엔진은 `AnswerEngine`을 구현하고 `registry.ts`에 등록하며, 엔진이 돌려준 content id는 반드시 `retrieveByIds`(현재 RLS 컨텍스트)로 다시 읽는다. 엔진 실패 시 다른 엔진으로 넘어가는 코드는 쓰지 않는다(폴백 없음, Q112). 엔진 동작을 바꾸는 변경은 `npm run golden`으로 전후를 비교한다 (2026-10-24, S1)
- **새 테이블은 `tenant_id`와 RLS 분류(A·B·C·D, `docs/DB.md`)를 같은 마이그레이션에 넣는다**. 정책 없는 테이블을 만들지 않는다 (2026-10-17, 신규 테이블 10개가 정책 없이 생긴 점검 결과)
- **고객 경로의 AI에는 폴백을 두지 않는다**: 장애·상한 시 FAQ 직반환과 "확인 필요"로 동작한다. 위치 답변은 `docs/SECURITY_REGION.md`를 따르고 경로가 확정되기 전에는 쓰지 않는다 (2026-10-17, ADR-003)
- **로그·화면·DB에 질문 원문·키·이메일 평문을 남기지 않는다** (키는 끝 4자리만). 운영자 화면은 이메일을 가린다 (2026-10-17, F3-68·76, ADR-007)
- **요청 안에서 1분 넘게 걸리는 일은 작업(`jobs`)으로 보낸다**. 같은 작업은 멱등이어야 한다 (2026-10-17, ADR-006)

## Operating Patterns (Claude Code 실전 사례집 P1~P6 차용, 2026-10-16)
규칙마다 "언제, 어떤 사고 때문에" 생겼는지 적는다. 이유가 없는 규칙은 지울 후보다.
- **P1 규칙에는 날짜와 사고를 붙인다** — 이 파일의 새 규칙은 `(YYYY-MM-DD, 계기)` 꼬리표를 단다
- **P2 승인은 사람만 한다** — 콘텐츠 승격(published), 테넌트 개설, 외부 발신은 사람만. DB 제약과 역할 정책으로 막고, 승인자·일시를 남긴다 (2026-10-16, 설계 원칙)
- **P3 같은 모델의 자기검토를 믿지 않는다** — 공용 FAQ 승격 전 "반증부터 하는" 검토 패스를 따로 두고, 골든 세트 평가는 별도 스크립트로 돌린다 (2026-10-16, 설계 원칙)
- **P4 문서가 아니라 장치로 막는다** — 고객사명 노출·CSV 커밋·시크릿은 `.githooks/pre-commit`이 차단한다. GitHub Actions는 2026-11-01까지 한도 초과로 멈춰 있으므로 그때까지 로컬 훅이 유일한 게이트다 (2026-10-16, Actions 한도)
- **P5 실측과 추정을 다른 말로 쓴다** — 대시보드·사례집·보고의 숫자에 실측/추정/미완 라벨을 붙인다. 근거 없는 "완료"·"안전"은 쓰지 않는다 (2026-10-16, 설계 원칙)
- **P6 상시 문맥은 줄인다** — 이 파일은 규칙만. 배경·결정 이유는 `docs/PRD.md`, 절차는 `.claude/skills/`로 보낸다 (2026-10-16, 설계 원칙)

## Before Implementing a Feature
- PRD의 기능(F1~F6) 하나를 처음 구현하기 전에 `grill-spec` 스킬로 질문 라운드를 돈다. 설정값을 모르면 지어내지 않고 `DECISION_NEEDED`, 문서끼리 충돌하면 `DOC_CONFLICT`로 보고하고 멈춘다 (2026-10-16, 사례집 C1 차용)

## Persistence 역할 분리
- PROGRESS.md: 태스크·단계 추적 (git 추적)
- MEMORY.md: 컨텍스트·결정 보존 (gitignore)
- 혼용 금지

## Memory System
- 경로: C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md

### 세션 시작 루틴
1. ctx.json + MEMORY.md 로드
2. C:\Users\shin.buheon\.claude\projects\pending\pending.md 미처리 항목 확인 → 사용자 알림
3. PROGRESS.md 로드 → 중단 지점 한 줄 요약

### 세션 종료 루틴 ("끝"·"완료"·"고마워" 발화 시)
1. 미저장 산출물 확인 → Notion 저장 제안
2. PROGRESS.md 업데이트
3. 중요 결정 → MEMORY.md 저장 제안

## Notion 저장 규칙
- DB: Notes & Drafts (ID: eba651f1309c4a7ab3403f1bb492c1e6)
- 네이밍: [YYYY-MM-DD] claude-nav [유형] [제목]
- 실패 시 C:\Users\shin.buheon\.claude\projects\pending\pending.md 기록
