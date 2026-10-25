# ARCHITECTURE — claude-nav

## Purpose
고객에게 유료로 배포하는 멀티테넌트 SaaS를 **소수 인원(1~2명)이 운영**할 수 있는 최소 구성으로 설계한다. 결정의 근거는 [adr/](adr/README.md), 위험과 배포 게이트는 [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). 고객 데이터(DB·S3)는 **계약 시 지정한 AWS 리전**에 저장하며(특정 리전명을 코드·문서에 박지 않는다), 계정 발급 경로(클래스메소드 경유 AWS Japan 파트너 계약)와는 별개다. 위치 답변은 [SECURITY_REGION.md](SECURITY_REGION.md)의 5층 표를 따른다.

## Current State (2026-10-17, 실측)
- **v0 = 로컬 내부 콘솔.** Next.js 16 + 로컬 Docker Postgres(pgvector·pg_trgm). 인증 없음, 사용자는 상수 `OPERATOR`.
- 파싱은 Python 자식 프로세스(임시 폴더에서 실행). 파일·키·사전은 B5에서 저장소·비밀 저장소·DB로 옮겼다.
- 문서 확인·Analytics 수집은 요청 안에서 실행하거나 로컬 작업 스케줄러가 CLI를 호출한다.
- AI는 Anthropic API 직접 호출. 검색은 어휘 검색(`pg_trgm`)뿐이고 임베딩은 쓰지 않는다.
- 기능: 자산화(F6), 문의창구(F1), 공식 문서 감시, 지식 자산 현황, 사용량 대시보드(F3, 실키 미검증).
- **B1 완료(2026-10-18)**: 모든 DB 접근이 `withTenant`에 해당하는 `db`·`runAs` 컨텍스트를 거치고(컨텍스트 없으면 오류), 앱 DB 역할은 RLS를 우회할 수 없으며, 26개 테이블 전부에 정책이 있고, 자동 교차 테넌트 테스트가 게이트다.
- **B2 완료(2026-10-18, 코드 측)**: 모든 진입점이 서버 게이트(세션·역할)를 거치고 로컬 경로 입력은 운영에서 꺼진다. Cognito 로그인 흐름만 DN-3 이후 남았다.
- **B3 완료(2026-10-18)**: 공식 문서 확인·사용량 수집·AI 분해가 Postgres `jobs` 큐의 작업이고, 버튼은 작업을 등록만 한다. 작업자(`npm run worker`)·일 1회 스케줄 등록(`npm run jobs:schedule`)이 있다. 파싱(`ingest.parse`)은 파일 저장소 추상화(B5)와 함께 옮긴다.
- **B4 완료(2026-10-18)**: AI 호출이 제공자 인터페이스 + DB 계량·한도 뒤로 들어갔다(Bedrock 어댑터는 미검증, DN-4).
- **B5 완료(2026-10-18)**: 업로드 원본은 객체 저장소(`src/lib/storage`), 고객 Analytics 키는 비밀 저장소(`src/lib/secrets`), 마스킹 사전은 DB(`mask_entities`)에 있고 파싱은 `ingest.parse` 작업이다. 로컬 디스크 어댑터는 개발 전용이고 운영은 거부한다. S3·Secrets Manager 어댑터는 접근 권한 확보 전이라 미검증.
- **B6 완료(2026-10-18)**: 구조화 로그(허용 필드·요청 id·작업 id), `/healthz`·`/readyz`, 알림 발신함과 P1·일일 요약, 보존 소거(`retention.purge`), 오프보딩(내보내기·사람 승인 삭제·증빙), 공식 문서 허용 도메인 강제. SES 어댑터는 미검증.
- **B7 일부 완료(2026-10-18, AWS 없이 되는 부분)**: 컨테이너 이미지 3종(web·worker·migrate)과 `npm run deploy:verify`(빈 DB·운영 모드 기동 검증), 마이그레이션 드라이런 `npm run db:dryrun`, 마이그레이션 호환 규칙 검사, CI 파일 갱신(Actions 정지 중이라 미실행). **CDK 스택은 DN-3(AWS 계정·리전) 이후.**
- **아직 서버에 올릴 수 없다.** Cognito 로그인 흐름·CDK 스택·운영 준비(B8)·실제 AWS 어댑터 검증이 남았다. §8 참조.

## 1. 목표 구조 (v1)
```
 [브라우저] ──HTTPS──> [CloudFront + WAF] ──> [ALB] ──> ┌─ 웹 서비스 (Fargate) ──────┐
                                                        │ Next.js standalone          │
                                                        │ requireSession → withTenant │
                                                        └──┬───────────┬──────────────┘
                                          작업 등록(jobs)  │           │ presigned URL
                                                           ▼           ▼
 [EventBridge Scheduler] ──> ┌─ 작업자 (Fargate) ─────┐   [S3] 업로드 원본·내보내기
        일 1회 트리거          │ jobs 폴링(SKIP LOCKED) │       (버저닝·수명주기, KMS)
                             │ Node + Python 파서     │
                             │ (네트워크 차단 태스크) │
                             └──┬──────────┬─────────┘
                                │          │
        ┌───────────────────────┘          └────────────────────────┐
        ▼                                                           ▼
 [RDS Postgres (pgvector·pg_trgm)]                [외부 호출 — 제공자 인터페이스 뒤]
  RLS 강제 · PITR 14일 · 월 스냅샷                  ├ AI: Bedrock 지역 엔드포인트 (v1 기본)
  jobs · ai_usage_daily · audit_events …            ├ Anthropic 공식 문서 수집 (허용 도메인만)
                                                    ├ Claude Enterprise Analytics API (테넌트 키)
 [Cognito]  ← 웹이 토큰 검증                        └ (v2) Compliance API
 [Secrets Manager] ← 비밀 전부                     [SES] 알림 메일 · [CloudWatch] 로그·알람
```

| 구성요소 | 역할 | 결정 |
|---|---|---|
| 웹 서비스 | 화면·Server Action. 상태 없음, 파일·장부·비밀을 로컬 디스크에 두지 않음 | ADR-002 |
| 작업자 | 무거운 일(파싱·AI 분해·문서 확인·Analytics 수집·보존 삭제). 같은 코드베이스, 다른 진입점 | ADR-002·006 |
| RDS Postgres | 모든 영속 데이터. 테넌트 격리는 RLS | ADR-001·005 |
| Cognito | 로그인·초대·MFA. 토큰의 `tenant_id`·`role` 클레임을 서버가 검증 | ADR-004 |
| S3 | 업로드 원본·내보내기 묶음. 업로드는 presigned URL, 파서는 작업자만 | ADR-002 |
| Secrets Manager | DB 자격, AI 키, 테넌트별 Analytics 키 | ADR-008 |
| 제공자 인터페이스 | AI·저장소·비밀·메일 호출을 한 겹으로 감싸 구현을 바꿀 수 있게 함 | ADR-003 |
| CloudWatch·SES | 구조화 로그, 알람, 알림 메일 | ADR-007 |

## 2. 신뢰 경계와 데이터 분류
```
 신뢰 안 함 ─ 브라우저 입력, 업로드 파일, 외부 응답(공식 문서·Analytics), 모델 출력
 ──────────────── 경계: 서버 세션 검증(requireSession), 입력 검증
 신뢰 ─────────── 웹 서비스(역할이 검증된 요청만 DB로)
 ──────────────── 경계: withTenant(SET LOCAL) + RLS
 데이터 ───────── Postgres(테넌트 행), S3, 비밀
```
| 분류 | 예 | 취급 |
|---|---|---|
| 고객 개인정보 | 사용자 이메일·이름, 문의 질문 원문(자유 텍스트) | 최소 수집, 보존 13개월, 로그 기록 금지, 운영자 화면 마스킹 |
| 고객 자산 | 업로드 문서, 테넌트 FAQ | 테넌트 격리, 계약 종료 후 30일 보존 |
| 비밀 | DB 자격, AI 키, Analytics 키 | Secrets Manager, 회전, 화면·로그·DB 평문 금지 |
| 공용 콘텐츠 | 당사 검수 FAQ(`tenant_id IS NULL`) | 전 테넌트 읽기, 쓰기는 운영자만 |
| 운영 데이터 | 감사 로그, 작업·계량 기록 | 3년(감사), 테넌트 비식별 가능 |

## 3. 멀티테넌트 격리 (ADR-001·005)
- 단일 DB, 모든 테넌트 소유 테이블에 `tenant_id` 필수. 공용 행은 `tenant_id IS NULL`(해당 테이블을 명시).
- **앱 DB 역할**은 RLS를 우회할 수 없는 비소유자. 마이그레이션 역할은 분리한다. 연결 문자열에 `app.role`을 박지 않는다.
- 모든 DB 접근은 `withTenant(ctx, fn)` 한 곳을 통과한다: 트랜잭션을 열고 `SET LOCAL app.tenant_id`, `app.role`을 건 뒤 `fn` 실행. `prisma.*` 직접 호출은 린트로 금지.
- 운영자(cm_operator)도 서버가 검증한 역할로만 들어오고, 접근은 `audit_events`에 남긴다.
- 정책은 마이그레이션 파일에 포함한다(수동 SQL 적용 제거). 자동 교차 테넌트 테스트가 DB에서 테이블 목록을 읽어 정책이 없는 테이블이 생기면 실패한다.
- 고객이 공용 콘텐츠를 복제하면 `source_content_id`를 남겨 공용 원본이 갱신될 때 "새 판 있음"을 표시한다.

## 4. 주요 흐름
**지식이 만들어지는 길 (F6)**: 업로드(S3) → 작업 `ingest.parse`(작업자, 격리) → 페이지 텍스트 → `ai.decompose`(제공자 인터페이스) → 후보(Silver) → 사람이 마스킹·시효 확인 후 승인 → Gold. 승인은 사람만, DB 트리거가 시스템 역할의 게시를 막는다(P2).
**답이 나가는 길 (F1)**: 질문 → 캐시(출처 상태가 바뀌면 무효화) → 어휘 검색 → 등급·충돌·플랜 규칙으로 직반환 판정 → (필요 시) 생성 → 인용 검증 → 로그. 근거가 없으면 답하지 않고 미해결 큐.
**공식 문서 감시**: 작업 `docs.check`(일 1회) → 본문 해시 → 변경 이벤트 → 인용 FAQ를 재확인 대기 → 담당자가 해소·개정. 자동 해소 없음.
**사용량 수집 (F3)**: 작업 `analytics.collect`(테넌트별, 일 1회) → 활동 7일·비용 40일 재수집 → 원본(개인정보 제거) + 정규화 행. 400(아직 없는 날짜)은 최신 가능일로 줄여 재시도, 401·403은 키 확인 필요로 중단.
**보존·삭제**: 작업 `retention.purge`(주 1회) → 보존 기간 지난 개인정보 소거 → 감사 기록.

## 5. 비동기 작업 (ADR-006)
- `jobs(id, type, tenant_id, payload, status, attempts, run_at, locked_by, locked_until, last_error)`. 작업자는 `FOR UPDATE SKIP LOCKED`로 집어 가고 하트비트로 잠금을 연장한다.
- **구현(B3)**: `src/lib/jobs/` — `queue.ts`(등록·집기·하트비트·완료·실패), `worker.ts`(집어서 실행, 하트비트, 재시도), `handlers.ts`·`registry.ts`(종류별 핸들러), `view.ts`(화면용 읽기). 진입점은 `scripts/worker.mts`(상시 또는 `--once`)와 `scripts/jobs-schedule.mts`.
- 종류(구현): `docs.check`·`docs.index`(ADR-014 ②: 변경된 공식 문서만 헤딩 청크 재생성, docs.check가 기준선·변경 뒤 등록 + 일 1회 안전망)·`analytics.collect`·`ai.decompose`·`ingest.parse`·`alerts.dispatch`·`alerts.daily`·`retention.purge`(주 1회, KST 일요일)·`tenant.export`·`tenant.delete`(B6).
- 집기: 한 문장 `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING`. 잠금 120초, 작업자가 30초마다 연장. 잠금이 만료된 `running`은 다른 작업자가 이어 받고(시도 횟수 +1), 재시도가 소진된 만료는 `failed`로 닫는다.
- 재시도: 예외는 3회까지(대기 30초·2분·8분). 핸들러가 `ok:false`를 돌려주거나 `NonRetryableError`(키 거부·크레딧 없음·입력 오류)를 던지면 재시도 없이 `failed`. 오류 문구는 키 모양을 지우고 500자로 줄여 저장한다.
- 중복 방지: 같은 `job_key`의 진행 중(`queued`·`running`) 작업은 하나(부분 유일 인덱스). 버튼 연타·스케줄과 수동 실행의 겹침을 막는다. 일 1회 스케줄은 "오늘(KST) 스케줄이 등록한 같은 종류·테넌트 작업이 이미 있으면 건너뜀".
- 컨텍스트: 집기·완료는 전역 시스템 컨텍스트, 핸들러는 작업의 테넌트로 한정한 시스템 컨텍스트(전역 작업은 테넌트 없음). `jobs`는 RLS 분류 B — 테넌트는 자기 작업만 보고 전역 작업은 운영자·전역 시스템만 본다.
- 멱등성: `analytics.collect`·`docs.check`는 upsert·해시 기반이고, `ai.decompose`는 후보 저장과 상태 전환을 한 트랜잭션으로 묶고 이미 분해된 파일은 건너뛴다.
- 화면의 "지금 확인/수집/AI 분해"는 작업을 등록하고, 자산·사용량 화면의 "최근 작업"이 진행 상황(대기·진행·완료·실패, 요약·오류)을 3초마다 새로 읽어 보여 준다. 작업자가 꺼져 있어 1분 넘게 대기하면 안내가 뜬다.
- 큐 구현은 이 모듈 뒤에 있어 규모가 커지면 SQS로 교체할 수 있다(핸들러·화면은 그대로).

## 5-1. 저장소·비밀·마스킹 사전 (B5, ADR-008, 게이트 G4·G5)
- **객체 저장소(`src/lib/storage`)**: `ObjectStore { put·get·exists·delete }`. 키는 `tenants/<테넌트 id 또는 shared>/assets/<asset id>/<안전한 파일명>`이고 `assets.s3_key`가 이 키를 담는다. 어댑터 `local`(개발 전용, data/uploads, 키가 폴더 밖으로 못 나감)·`s3`(운영, 버킷 `S3_BUCKET_UPLOADS`, 선택 KMS, **미검증**)·`memory`(시험). `STORAGE_PROVIDER` — 운영은 지정 필수·s3만. 작업 핸들러는 읽기 전에 키가 그 asset의 소유 영역(`keyBelongsTo`)인지 확인한다.
- **업로드 흐름**: 업로드 액션이 저장소에 올리고 `assets(status=uploaded)`와 `ingest.parse` 작업을 만든다. 작업자가 저장소에서 읽어 임시 폴더에서 파이썬 파서로 파싱하고 페이지를 저장한다(멱등: 이미 파싱됐으면 건너뜀, 다시 실행하면 페이지를 새로 씀). 파일 문제(형식·손상)는 재시도 없이 asset을 `failed`로 표시하고, 저장소 읽기 같은 일시 오류는 재시도한다. 파일은 앱 디스크에 남지 않는다. 크기 상한 `UPLOAD_MAX_MB`(기본 50).
- **비밀 저장소(`src/lib/secrets`)**: `SecretStore { get·put·delete }`, 논리 이름 `analytics/<테넌트 id>`. 어댑터 `file`(개발 전용, data/secrets, 권한 600, 환경 변수 `SECRET_…`가 우선)·`aws`(Secrets Manager, 비밀 ID `<SECRETS_PREFIX>/<이름>`, 삭제는 복구 기간 없이 즉시, **미검증**)·`memory`. `SECRETS_PROVIDER` — 운영은 지정 필수·aws만. DB(`analytics_keys.secret_arn`)에는 참조 문자열·마지막 4자리·상태만 두고 값은 두지 않는다. 키는 로그·오류·감사 기록에 쓰지 않는다. 앱 기동 비밀(DB 자격·AI 키)은 환경 변수로 주입한다(운영은 컨테이너 비밀 주입, B7).
- **마스킹 사전(`src/lib/mask`, 테이블 `mask_entities`, 분류 C)**: 운영자가 `/masking`에서 추가·퇴역(지우지 않고 이력 보존)한다. 같은 이름(대소문자 무시)의 활성 행은 하나. 읽기는 모든 역할, 쓰기는 운영자·시스템. 이름은 로그·감사 기록에 쓰지 않고 감사에는 id만. `findMaskHints(text, 이름 목록)`·`checkApprovalGates(…, 이름 목록)`는 목록을 인자로 받는 순수 함수이고 읽기는 `loadEntities`(프로세스 내 30초 캐시)가 한다. 사전이 비면 검수 화면과 사전 화면이 경고한다(고객사명 자동 탐지 꺼짐).
- **로컬 디스크 규칙**: `data/uploads·secrets·mask·tmp` 경로는 개발 전용 어댑터(storage/local, secrets/index, auth/dev) 밖에 없고, 파일 쓰기는 `os.tmpdir()` 안에서만 한다(`tests/storage.test.ts`가 소스를 스캔해 막는다).

## 5-2. 관측성·알림·보존·오프보딩 (B6, ADR-007·011, 게이트 G6)
- **구조화 로그(`src/lib/log.ts`)**: 한 줄 JSON을 표준 출력으로(컨테이너는 CloudWatch가 수집). **허용 필드 목록**의 키만 남고(`entry`·`role`·`status`·`durationMs`·`jobType`·`jobId`·`errorName`·`provider`·`model`·토큰·금액 등), 그 밖의 키·객체·배열 값은 버려지며, 문자열 값은 이메일·API 키 모양을 가리고 200자로 줄인다. 그래서 질문 원문·답변·이메일·키·고객사명은 필드로 넘겨도 남지 않는다. 요청 id(진입점 래퍼가 부여)·작업 id는 AsyncLocalStorage로 따라다니고 테넌트 id는 DB 컨텍스트에서 붙는다. 앱 코드의 `console.*`는 ESLint와 테스트가 금지한다(`log.ts`만 출력). 레벨은 `LOG_LEVEL`.
- **무엇을 남기나**: 액션 실행(진입점 이름·역할·소요 시간)·권한 거부·예상 못 한 오류(오류 이름만), 작업 시작·종료·재시도·잠금 상실, AI 호출(제공자·모델·토큰·금액·소요 시간)·한도 도달, 보존 소거 건수, 알림 생성, 헬스체크 실패.
- **헬스체크(`/healthz`·`/readyz`)**: 공개 Route Handler(세션 게이트 밖, GET만, 데이터 접근 모듈을 직접 import하지 않음 — 테스트가 고정). `/healthz`는 프로세스 + DB 연결(ECS 상태 확인), `/readyz`는 DB·인증·저장소·비밀·알림 설정이 이 환경에서 유효한가(막음) + AI 설정·10분 넘게 대기한 작업(알림만). 응답은 검사 이름과 통과 여부뿐이다.
- **알림(`src/lib/alerts`)**: 만드는 쪽이 `createAlert`로 `alerts` 발신함(분류 E, 같은 `dedupe_key`는 한 번)에 넣고 `alerts.dispatch` 작업이 어댑터로 보낸다 — 요청 경로가 메일 장애로 느려지지 않는다. 실패하면 시도 횟수·오류를 남기고 작업이 재시도하며 보낸 것은 다시 보내지 않는다. 어댑터 `log`(개발, 종류·등급만 로그)·`ses`(운영, 미검증). 수신자 `ALERT_RECIPIENTS`(주·부 담당, DN-2).
- **알림 규칙(ADR-007)**: **즉시(P1)** — AI 전체 일 상한 80%·100% 도달(구현). 전면 장애는 외부 모니터가 `/healthz`를 보고, 격리 의심은 사람이 보고한다(RB-5). **일일 요약(P3, 매일)** — 24시간 작업 실패·10분 넘게 대기한 작업·재확인 대기(가장 오래된 날수, 3일 넘으면 표시)·AI 사용량과 월 상한 80% 테넌트 수·못 보낸 알림·마지막 보존 소거. 본문에는 건수·종류·기간만 쓴다.
- **보존 소거(`retention.purge`, 주 1회)**: 문의 13개월(테넌트 `retention_months`)·사용자별 비용의 이메일·이름 13개월·감사 로그 36개월·끝난 작업 기록 90일·보낸 알림 12개월. 결과 건수만 감사 이벤트로 남기고 `dryRun` 미리보기가 있다. 업로드 원본은 오프보딩 삭제가 지운다(계약 종료 후 30일).
- **오프보딩(`src/lib/offboarding`, 화면 `/offboarding`, 테이블 `data_exports`)**: 해지 통보(테넌트 `readonly`, 읽기 전용의 실제 강제는 BILLING 단계) → `tenant.export` 작업이 표별 JSON·CSV(수식 시작 문자 무력화)와 원본 사본·manifest(건수·해시)를 `tenants/<id>/exports/<요청 id>/`에 저장 → 운영자가 고객 수령 확인 → 통보일 + 30일 유예 → **사람(운영자)이 삭제 승인** → `tenant.delete` 작업(전역 작업, 승인·유예를 다시 확인)이 저장소 객체·비밀·DB를 자식부터 지우고 증빙(`data_exports.evidence`, 테넌트 없는 감사 이벤트 `tenant.deleted`)을 남긴다. 승인은 DB 트리거 `guard_delete_approval`이 운영자 역할만 허용한다(시스템 작업·고객 역할 거부, 승인 기록 없는 실행 거부, P2). 내보내기의 고객 전달(서명 URL 다운로드)은 B7.
- **공식 문서 수집 허용 도메인**: `OFFICIAL_DOC_ALLOWLIST`(기본 4개 호스트, https만, 사용자 정보·포트·목록 밖 호스트 거부)를 모든 수집 요청 전에, 리다이렉트는 한 단계씩 같은 규칙으로 검사한다(SSRF 방지).

## 5-3. 고객 화면과 i18n (S3, Q100·Q106·Q107)
- **화면**: `/app`(임직원 홈 = 문의창구: 답변 기준 3단계 안내, 확정 FAQ 바로 시작 질문, 이번 달 AI 답변 횟수·월 상한, 테넌트의 적용 플랜을 자동으로 질문에 반영), `/app/faq`(공용 + 사내 확정 FAQ 목록·검색, 등급·기준일·재확인 표시), `/app/admin`(담당자 확인 대기 질문 → 사내 FAQ로 게시 또는 폐기, 사내 FAQ 직접 작성, 사용량 읽기 전용). 레이아웃 `/app/layout.tsx`는 DB를 읽지 않고 세션 역할로 메뉴만 가른다.
- **데이터 경계**: 화면은 기존 RLS 위에 그대로 선다 — 임직원 컨텍스트에서 `contents`는 공용(NULL) + 자기 테넌트 행만, `inquiries`·`ai_usage_daily`는 자기 테넌트 행만 보인다. 새 질의 규칙을 더하지 않았다.
- **사내 FAQ(`src/lib/tenant/faq.ts`)**: 관리자가 쓰는 것 자체가 승인이라 검수 큐를 거치지 않고 `contents(status=published, scope=tenant, tenant_id=자기)`에 바로 게시한다. 게이트는 길이·문구 복원·이메일/전화 금지이고, 역할은 DB 트리거 `guard_publish`가 다시 검사한다(임직원·시스템 거부). 출처는 "사내 FAQ (관리자 작성)"으로 남아 등급 B다. 담당자 확인 대기 질문(`inquiries.needs_review`)에 답하면 그 질문이 `answered`로 닫히고 같은 트랜잭션에서 FAQ가 생긴다. 다른 테넌트의 질문은 RLS에 보이지 않아 닫을 수 없다.
- **역할별 진입**: 로그인 뒤 운영자 → `/`, 고객 → `/app`. 운영자 전용 화면을 고객이 열면 403 화면에 `/app` 링크. 운영자 메뉴에 "고객 화면"(미리보기)이 있다.
- **i18n(`src/lib/i18n`)**: `ko.ts`(기본 사전, 키 "화면.요소")·`ja.ts`(자리만, 검수된 번역만 넣음)·`index.ts`(순수 `t`·`translator`·`fmtDate`·`fmtUsd`)·`server.ts`(쿠키 `nav_locale`로 로케일). 고객 화면만 쓴다. 운영자 콘솔은 당사 내부 도구라 한국어 고정. 전환 UI는 일본 파일럿 때.
- **사이오닉 PoC에서 가져온 패턴(Q100)**: 답변 기준 3단계 안내 패널, "확정 FAQ에서 바로 시작" 질문 칩, 상단 지표 3개(확정 FAQ·확인 대기·AI 작업/상한), "검수 대기 자료는 검색하지 않습니다" 표기. 코드는 가져오지 않았다.

## 6. AI 호출 (ADR-003·010)
- **고객의 Claude 구매 경로와 별개**(2026-10-25): 타겟 고객 대부분은 AWS Marketplace에서 Claude Enterprise를 구독한다. 그 시트·토큰은 고객의 것이고, 네비게이터가 답변 생성·분해에 쓰는 AI는 당사 계정의 Bedrock(운영)·Anthropic(내부)이다. 사용량 대시보드는 고객 조직의 Analytics API를 읽을 뿐 고객의 모델 호출을 대신하지 않는다.
- **제공자 인터페이스(`src/lib/ai/types.ts`)**: `AiProvider { name; available(); modelFor(tier); structured(req) }`. `structured`는 시스템·사용자 프롬프트와 도구 정의(출력 스키마 강제)를 받아 도구 입력과 토큰 수를 돌려준다. 분해·답변은 이 한 가지 호출 위에 서 있어서 임베딩 등 새 용도는 같은 방식으로 더한다. 어댑터: `providers/anthropic.ts`(내부 v0·평가 전용), `providers/bedrock.ts`(Converse API, 미검증 — DN-4), `providers/fake.ts`(시험·계약 기준 구현).
- **선택(`provider.ts`)**: `AI_PROVIDER`. 개발은 비우면 anthropic, 운영은 지정 필수·anthropic은 `AI_ALLOW_DIRECT_ANTHROPIC=1`일 때만·fake 거부. 모델 ID는 코드가 아니라 어댑터의 환경 변수(`MODEL_*`·`BEDROCK_MODEL_*`)에서만 온다.
- **폴백 없음**: 호출이 실패해도 다른 제공자로 넘어가지 않는다. 한도 도달(`AiLimitError`)·설정 없음(`AiUnavailableError`)·장애 모두 답변 경로에서는 FAQ 직반환과 "확인 필요"(미해결 큐)로 끝난다. 작업(분해)에서는 재시도 불가 오류로 `failed`.
- **계량(`meter.ts`)**: `ai_usage_daily`에 (테넌트 또는 내부=NULL)·일(KST)·모델·용도·출처별 한 행으로 누적(호출 수·입출력 토큰·마이크로달러·실측/추정). 과금 대상 테넌트는 호출한 컨텍스트의 테넌트다. 예외로 끝난 호출은 토큰을 몰라 기록하지 않는다.
- **단가(`pricing.ts`)**: `model_prices`는 지우거나 고치지 않고 행을 추가하는 이력(모델·시행일 유일). 호출 당일(KST)에 유효한 최신 행을 쓰고, 표에 없으면 보수적 추정 단가(3/15)와 "추정" 표시. 금액 = 단가(USD/100만 토큰) × 토큰 = 마이크로달러 정수.
- **한도**: ① 전체 하루 상한(모든 테넌트 합, `AI_DAILY_LIMIT_USD`, 기본 $5) ② 테넌트 월 상한(`tenant_entitlements.ai.monthly_limit_micro_usd`, 없으면 `AI_DEFAULT_MONTHLY_LIMIT_USD`, 기본 $50). 증액은 운영자만(RLS가 고객 역할의 쓰기를 거부). 검사와 기록은 한 트랜잭션이 아니어서 동시 호출이 겹치면 호출 몇 건만큼 넘을 수 있는 **소프트 상한**이다.
- **알림**: 80%·100%를 처음 넘는 호출이 `audit_events`에 `ai.limit_warn`·`ai.limit_reached`를 한 번만 남긴다(target `scope:테넌트:기간`). 메일 발송은 B6가 이 이벤트를 소비한다.
- **전역 시스템 컨텍스트**: 전체 합 조회·기록·알림은 호출한 요청의 역할로는 다른 테넌트 행을 볼 수 없어서 `meter.ts` 안에서만 `ctxSystem(null)`로 실행한다(합계·누적·이벤트만 다루고 행을 돌려주지 않는다).
- 운영자 콘솔 홈에 제공자·모델·오늘 전체·이번 달 테넌트별 비용과 월 상한(80% 넘으면 빨강)을 보인다. 테넌트별 원가·마진 화면(`/ops/cost`)은 BILLING 단계.
- 임베딩은 골든 세트로 어휘 검색 재현율을 측정한 뒤 도입 여부를 결정한다(미도입). 모델 교체 시 골든 세트 회귀 평가.

## 6-1. 답변 엔진 (S1, ADR-013)
- `src/lib/answer/`: `types.ts`(인터페이스·Hit·Generated·EngineUnavailableError), `own.ts`(현재 pg_trgm 검색 + Sonnet 생성을 감쌈, 번호→content id 변환), `fake.ts`(시험용, 운영 거부), `registry.ts`(`answer.engine` 읽기·`engineFor`·`setTenantEngine` 감사 기록), `validate.ts`(공통 인용 검증기·캐시 키).
- 공통 파사드 `src/lib/ask/ask.ts`: 엔진 선택 → 캐시(키에 엔진 포함) → `search` → **수화**(`retrieveByIds`, 현재 RLS 컨텍스트로 다시 읽어 남의 테넌트 id는 버림) → 직반환 → `generate` → `groundSentences` → 저장(`inquiries.engine`).
- 폴백 없음(Q112): 설정된 엔진을 쓸 수 없으면 `engine_unavailable`로 "확인 필요", 감사 `inquiry.engine_unavailable`, 일일 요약에 건수. storm 어댑터·`storm.sync`/`storm.purge` 작업은 S2.
- 운영자 설정 `/tenants`(엔진·AI 월 상한, 승인 행위 → `audit_events(tenant.entitlement)`). 골든 하네스 `npm run golden`(docs/golden/README.md).
- **공식 문서 코퍼스(ADR-014 ③)**: `Hit.kind = gold | official`. own `search`는 `retrieve`(Gold) + `retrieveOfficial`(청크)을 함께 반환, 공통 층은 `retrieveByIds`·`retrieveOfficialByIds`로 kind별 수화. 직반환은 Gold만, 컨텍스트 Gold 8 + 공식 4, 공식 청크만 인용하면 등급 D·안내 문구, 출처는 발췌 300자+링크(전체 본문 미노출), 청크 교체 시 캐시 무효. ④: D 등급 답은 `src/lib/answer/autocandidate.ts`가 전역 시스템 컨텍스트로 공용 `qa_candidates`에 자동 등록(상한·중복·감사), 검수 큐에 "문의창구 자동 후보" 배지와 공식 근거 링크.
- **고객사 운영 컨텍스트(ADR-015 F11, 2026-10-25)**: `tenant_context_records`(분류 B)와 `src/lib/tenant/context.ts`. `ask`는 캐시 키를 만든 뒤 `relevantContext`(상위 5건·≤1,500자)와 `tenantGlossaryTokens`(용어 동의어·영문)를 함께 읽어 `EngineContext.contextBlock`·`extraTokens`로 엔진에 넘긴다. own 엔진은 `extraTokens`를 `retrieve`·`retrieveOfficial`의 토큰 일치에 더하고, `generate`는 블록을 사용자 프롬프트 앞에 붙인다. 공통 층이 수화·검증·저장을 그대로 맡으므로 다른 엔진(storm)도 같은 블록·토큰을 받는다. 쓰기는 `tenantContextAction`·`tenantContextRetireAction`(ROLES.admin, 게이트 `checkContextInput`, 감사 `context.create`·`context.retire`), 개정은 새 행 + `supersedes`.

## 7. 설정 계층
| 층 | 예 | 위치 |
|---|---|---|
| 스택(배포 단위) | 리전, 모델 ID, AI 제공자, 도메인 | 환경 변수 / CDK 컨텍스트 |
| 테넌트 | 플랜 구간, 한도(entitlements), 보존 기간, 폴백 허용, 알림 수신 | DB(`tenants`·`tenant_entitlements`) |
| 요청 | 질문자 플랜 | 요청 컨텍스트 |

코드가 플랜 이름·리전명으로 직접 분기하지 않는다.

## 8. v0 → v1 기반 공사 (순서 고정)
기능 개발보다 **먼저** 한다. 앞 단계가 뒤 단계의 전제다. 진행은 [ROADMAP.md](ROADMAP.md)와 `PROGRESS.md`.

| 단계 | 내용 | AWS 필요 | 게이트 |
|---|---|---|---|
| B0 ✅ | `npm run verify`(lint·타입·단위·DB 통합·빌드·운영 의존성 audit), ADR·문서 정리 | 아니오 | G8 일부 |
| **B1 ✅** | **테넌트 컨텍스트**: DB 역할 분리, `withTenant`, 전 호출부 이전, 린트 규칙, 모든 테이블 `tenant_id`·정책 마이그레이션, 자동 교차 테넌트 테스트 | 아니오 | **G3** |
| **B2 ✅** | **인증 계층**: `requireSession`, 인증 공급자 어댑터(로컬 개발용 + Cognito), 모든 action·page 게이트와 검사 테스트, 로컬 경로 입력 기능 개발 전용화 | 어댑터 검증만 예 | G1·G2 |
| **B3 ✅** | **작업 큐**: `jobs` 테이블·작업자 진입점, 기존 수집·감시·파싱·분해를 작업으로 이전 | 아니오 | G4 일부 |
| **B4 ✅** | **AI 제공자 인터페이스 + 계량**: `ai_usage_daily`, 테넌트 상한, 전역 장부 폐기. Bedrock 어댑터는 접근 권한 확보 후 | 어댑터 검증만 예(DN-4) | G9 |
| **B5 ✅** | **저장소·비밀·마스킹 사전 추상화**: 로컬 디스크/S3, 파일/Secrets Manager, 마스킹 사전 DB화 | 어댑터 검증만 예 | G4·G5 |
| **B6 ✅** | **관측성·보존**: 로거·요청 id·`/healthz`, 알림 규칙, `retention.purge`, 오프보딩 내보내기·삭제 | 알람만 예 | G6 |
| **B7 ◐** | **IaC·이미지·파이프라인**: 웹·작업자 Dockerfile ✅, 이미지·운영 모드 검증 ✅, 마이그레이션 드라이런 ✅, CI 파일 ✅(미실행), **CDK 스택(staging)·배포 파이프라인 연결 ⏳ DN-3 이후** | 예 | G7·G8 |
| B8 | **운영 준비**: 런북 10종 검증, 복구 훈련, 법무 문서 검토, 부 담당 지정 | 예 | G7·G11·G12 |

B0~B6은 AWS 없이 로컬에서 끝낼 수 있다. B7~B8과 어댑터 검증이 AWS 계정·리전(DN-3)을 요구한다.

## 9. 확장 경로 (지금 만들지 않음)
- **전용 스택**: 거주 요건이 강한 고객에게 같은 코드를 CDK로 별도 스택에 배포(ADR-001). 스택 단위 설정만 지키면 된다.
- **SQS 전환**: 작업 인터페이스 교체(ADR-006).
- **벡터 검색**: 골든 세트 측정 결과가 요구할 때(ADR-003).
- **SSO·Compliance API**: v2.

## Related Docs
- [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) · [adr/README.md](adr/README.md) · [DEPLOY.md](DEPLOY.md) · [DB.md](DB.md) · [AUTH.md](AUTH.md) · [AI_SYSTEMS.md](AI_SYSTEMS.md) · [SECURITY_REGION.md](SECURITY_REGION.md) · [RUNBOOK.md](RUNBOOK.md) · [SECURITY.md](SECURITY.md)
