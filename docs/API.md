# API — claude-nav

## Purpose
앱이 호출하는 외부 서비스와, 앱이 노출하는 진입점(Server Action·Route Handler)을 정리한다.

## Current State (2026-10-18, B2)
- 진입점은 **Server Action 22개**(`src/app/actions.ts`) + 로그인·로그아웃 2개(`src/app/login/actions.ts`)이고 Route Handler는 없다. 전부 게이트 래퍼로 만들었고 역할은 아래 표대로 서버에서 검사한다(→ AUTH.md).
- 외부 연동: Anthropic API(직접), Anthropic 공식 문서 HTTP 수집, Claude Enterprise Analytics API(모의 서버로만 검증, 실키 미검증). Bedrock·Cognito·SES·S3는 미구현.

## 외부 연동
| 대상 | 용도 | 구현 | 인증 | 메모 |
|---|---|---|---|---|
| Anthropic API (직접) | 답변 생성·분해 | **구현(내부 v0·평가 전용, 운영은 `AI_ALLOW_DIRECT_ANTHROPIC=1` 명시 시에만)** | API 키(`ANTHROPIC_API_KEY`) | 고객 경로에서는 쓰지 않는다(ADR-003). 저장은 미국, 추론 기본 글로벌 → [SECURITY_REGION.md](SECURITY_REGION.md) |
| Amazon Bedrock | 고객 경로 답변·분해·임베딩 | **어댑터 구현·미검증(B4, 접근 권한 확보 전)**. 임베딩은 미도입 | IAM 역할 | 지역 엔드포인트 기본. 접근 권한 확보가 선행(DN-4) |
| Anthropic 공식 문서(HTTP) | 일 1회 수집·변경 감시 | **구현**(`src/lib/docs/`) | 없음 | `support.claude.com`·`platform.claude.com` 등은 `URL + .md` 원문, `www.anthropic.com`은 HTML 본문 추출. 호스트당 1초 간격, 요청 헤더에 연락처, 3회 연속 실패 시 건너뜀. **허용 도메인 목록(`OFFICIAL_DOC_ALLOWLIST`)을 코드에서 강제(B6)**: https만, 리다이렉트도 한 단계씩 검사. `.md` 주소는 문서화된 계약이 아님(변경 시 조용히 깨질 수 있음) |
| Claude Enterprise Analytics API | 활동·시트·비용·토큰·채택 | **구현(실키 미검증)**(`src/lib/analytics/`) | 고객 Primary owner가 발급한 `read:analytics` 키, `x-api-key` + `anthropic-version` | `https://api.anthropic.com/v1/organizations/analytics/`. 2026-01-01 이후, 활동 1일 지연, 비용 월 마감+7일까지 수정, 조직당 60 rpm(자체 30 rpm), 커서는 질의에 고정, 금액은 센트 소수 문자열. 키 없이 호출하면 401(경로 실재 확인, 2026-10-17). 응답은 "(Beta)" 표기 |
| Claude Compliance API | 감사 로그·개별 행동·대화 | 미구현(v2) | 별도 키, 테넌트 opt-in | Analytics가 사용량을 맡는다 |
| Amazon Cognito | 인증 | **ID 토큰 검증만 구현(B2)**, 로그인 흐름은 DN-3 이후 | | AUTH.md |
| Amazon SES | 알림 메일 | **어댑터 구현·미검증(B6, AWS 계정 확보 전)** | IAM 역할 | 일일 요약·P1 알림. 발신 `SES_FROM`, 수신 `ALERT_RECIPIENTS` |
| Amazon S3 | 업로드 원본 저장 | **어댑터 구현·미검증(B5, 접근 권한 확보 전)**. 내보내기·presigned URL은 B6 | IAM 역할 | 버킷 `S3_BUCKET_UPLOADS`, 선택 KMS |
| AWS Secrets Manager | 고객 Analytics 키 보관 | **어댑터 구현·미검증(B5)** | IAM 역할 | 비밀 ID `<접두사>/analytics/<테넌트 id>` |

## 진입점 (Server Action) — 모두 게이트 적용(B2)
역할 표는 `tests/auth.test.ts`의 `EXPECTED_ACTIONS`와 같아야 하며, 다르면 테스트가 실패한다.

| 영역 | 액션 | 필요 역할 | 비고 |
|---|---|---|---|
| 자산 | `ingestPathAction`·`importQa76Action`·`importOfficialAction` | cm_operator + **개발 전용 플래그** | 로컬 경로 읽기. 운영에서는 항상 거부, 개발에서는 `ENABLE_LOCAL_PATH_INGEST=1`일 때만 |
| 자산 | `uploadAction`, `decomposeAction` | cm_operator(·tenant_admin) | `uploadAction`은 저장소에 올리고 `ingest.parse` 작업을 등록, `decomposeAction`은 `ai.decompose` 작업을 등록만 한다(B3·B5) |
| 마스킹 | `addMaskEntityAction`, `retireMaskEntityAction` | cm_operator | 마스킹 사전 추가·퇴역(감사에는 id만) |
| 오프보딩 | `startOffboardingAction`, `confirmExportAction`, `approveDeletionAction`, `cancelOffboardingAction` | cm_operator | 해지 통보·수령 확인·**삭제 승인(사람만, DB 트리거)**·취소. 삭제는 승인된 요청만 작업이 실행 |
| 검수 | `approveAction`·`rejectAction`·`mergeAction`·`bulkApproveAction`·`assignPlanAction` | cm_operator | 승인은 사람만(P2) |
| 사내 FAQ | `tenantFaqAction`, `tenantDiscardInquiryAction` | tenant_admin·cm_operator | 관리자가 자기 테넌트의 Gold(scope=tenant)를 직접 게시(게이트: 길이·문구 복원·이메일/전화 금지, DB 트리거가 사람 역할만 허용). 담당자 확인 대기 질문을 닫거나 폐기 |
| 사내 컨텍스트 | `tenantContextAction`, `tenantContextRetireAction` | tenant_admin·cm_operator | F11(ADR-015): 관리자가 자기 테넌트의 규칙·용어(·결정·담당자)를 적고 개정(supersede)·폐기한다. 게이트: 제목 2~120자·내용 5~2,000자, 이메일·전화·마스킹 사전 표현 금지, 담당자는 개인 연락처 금지, 용어가 아니면 근거 필수. 테넌트 없는 운영자 호출은 거부. `audit_events(context.*)` |
| 문의 | `askAction`, `verdictAction`, `resolveAction` | any(member·tenant_admin·cm_operator), cm_operator, cm_operator | 임직원이 쓸 수 있는 유일한 진입점. 임직원 화면은 F2 이후 |
| 인증 | `devLoginAction`, `logoutAction` | 공개 | 로그인은 dev 공급자일 때만 동작. 시스템 컨텍스트에서 실행하고 `audit_events`에 남김 |
| 문서 감시 | `checkDocsAction`, `clearReconfirmAction`, `startRevisionAction`, `ignoreDocCandidateAction`, `adoptDocCandidatesAction` | cm_operator | `checkDocsAction`은 `docs.check` 작업 등록(B3). `adoptDocCandidatesAction`(ADR-014 ①)은 후보를 `official_docs`(S-###, listed, watch)로 채택하고 새 코드만 `docs.check(only)` 작업 등록 |
| 사용량 | `createTenantAction`, `registerKeyAction`, `revokeKeyAction`, `collectNowAction`, `setGroupNameAction` | cm_operator | `collectNowAction`은 `analytics.collect` 작업 등록(B3) |
| 테넌트 설정 | `setTenantEngineAction`, `setTenantAiLimitAction` | cm_operator | S1(Q113): 답변 엔진(own·storm·시험용 fake)과 AI 월 상한. 승인 행위라 `audit_events(tenant.entitlement)`에 전·후 값 기록. 화면 `/tenants` |

형태: `act(name, ROLES.x, handler)`(= `defineAction`)가 세션 검사 → 역할 검사 → `runAs(세션 컨텍스트)`를 한 번에 거친다. 입력 검증·감사 기록은 각 핸들러가 한다. 게이트가 없는 export는 테스트가 실패시킨다.

## Route Handler
구현(B6) — 공개, GET만, 데이터 접근 모듈을 직접 쓰지 않음(`tests/auth.test.ts`가 파일 목록을 고정):

| 경로 | 메서드 | 역할 | 설명 |
|---|---|---|---|
| `/healthz` | GET | 없음 | **구현.** 프로세스·DB 연결. `{"status":"ok"}` 200 또는 `{"status":"degraded"}` 503. ECS·로드밸런서 상태 확인 |
| `/readyz` | GET | 없음 | **구현.** `{status, checks:{db,auth,storage,secrets,alerts,ai,queue}}`(이름→통과 여부). db·auth·storage·secrets·alerts가 실패하면 503, ai·queue는 알려만 줌. 값·오류 문구는 내지 않음 |

계획:

| 경로 | 메서드 | 역할 | 설명 |
|---|---|---|---|
| `/api/uploads/presign` | POST | tenant_admin, cm | S3 업로드 URL |
| `/api/exports/:id` | GET | tenant_admin | 내보내기 다운로드(서명 URL) |

## Rate Limits
- 문의창구: 사용자당 분 10회, 테넌트당 일 2,000회(구간별 조정, entitlements). 초과는 429.
- Analytics 호출: 자체 분당 30회(공식 한도 60의 절반), 429는 `Retry-After`만큼 대기 후 최대 3회, 5xx는 2회 재시도.
- 외부 호출 실패는 지수 백오프 후 작업 실패로 남긴다(B3).

## 입력 검증·오류 규약
- 모든 진입점은 서버에서 입력을 검증한다(길이·형식·허용 값). 클라이언트가 보낸 역할·테넌트 값은 신뢰하지 않는다.
- 오류 메시지에 비밀·내부 경로·원문 데이터를 싣지 않는다. 내부 사유는 로그(요청 id)로만.

## Related Docs
- [AI_SYSTEMS.md](AI_SYSTEMS.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [AUTH.md](AUTH.md) · [SECURITY.md](SECURITY.md)
