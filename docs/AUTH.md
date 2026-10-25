# AUTH — claude-nav

## Purpose
세 역할을 한 앱에서 나눈다. v1은 이메일 초대 + MFA, v2는 고객사 SSO. 결정: [ADR-004](adr/004-Cognito-인증과-서버-측-세션-게이트.md).

## Current State (2026-10-18, B2 구현)
- **게이트 구현 완료(개발용 공급자 기준).** Server Action 22개와 페이지 8개는 전부 `defineAction`/`definePage`로만 만든다. 세션이 없으면 `/login`으로, 역할이 모자라면 거부 결과·403 화면. 통과한 요청만 그 세션의 DB 컨텍스트(`runAs`) 안에서 실행된다.
- 공급자: `dev`(서명 쿠키, 개발 전용·운영 거부)는 동작·검증됨. `cognito`는 **ID 토큰 검증만** 구현(로컬 키쌍 테스트). 로그인 흐름(호스팅 UI·콜백·쿠키 교환·초대·MFA)은 Cognito 풀이 생기는 B7(DN-3) 이후 구현·검증한다.
- 로컬 경로 입력(`ingestPathAction`·`importQa76Action`·`importOfficialAction`)은 운영에서 항상 꺼지고, 개발에서는 `ENABLE_LOCAL_PATH_INGEST=1`일 때만 켜진다(G2). 자산 화면은 꺼진 상태를 안내 카드로 보인다.
- **고객 화면(S3, 2026-10-23)**: `/app`(문의창구)·`/app/faq`는 로그인한 모든 역할, `/app/admin`(담당자 확인 대기 질문 응답·사내 FAQ 게시·사용량 읽기)은 `tenant_admin`·운영자. 로그인 뒤 운영자는 `/`, 고객은 `/app`으로 간다. 운영자 전용 화면을 고객이 열면 403 화면에 "고객 화면으로 이동" 링크가 보인다. 고객 화면의 문자열은 i18n 사전(`src/lib/i18n`, ko 기본·ja 자리)에서 온다.

## 원칙
1. **서버가 판단한다.** 역할·테넌트는 서버가 토큰을 검증해 얻는다. 클라이언트가 보낸 값(폼 필드, 쿼리)으로 정하지 않는다.
2. **모든 진입점에 게이트.** 모든 Server Action과 페이지는 `defineAction`·`definePage`(공개는 `definePublicAction`·`definePublicPage`)로만 만든다. 래퍼가 `requireSession(roles)`를 호출한다. 래퍼 없이 만든 진입점은 자동 테스트(`tests/auth.test.ts`)가 소스를 스캔해 찾아 실패시킨다. Route Handler(`route.ts`)는 아직 없고, 생기면 같은 규칙을 먼저 정해야 테스트가 통과한다.
3. **운영 경로도 같은 문을 쓴다.** `cm_operator`도 로그인해야 하고 접근은 `audit_events`에 남는다.
4. **개발 우회는 운영에서 동작하지 않는다.** `dev` 공급자는 `NODE_ENV=production`이면 서명·검증·선택 모두 오류로 거부하고, 운영은 `AUTH_PROVIDER=cognito`가 아니면 시작하지 못한다(코드 자체는 번들에 있으나 도달 불가 — 테스트로 고정).
5. 승인(게시)·테넌트 개설·삭제는 사람만(P2). 시스템 역할은 게시할 수 없다(DB 트리거).

## Auth Flow (v1)
1. 운영자가 테넌트를 만들고 관리자 이메일을 초대한다.
2. Cognito가 초대 메일을 보낸다. 관리자는 비밀번호와 **MFA**를 설정한 뒤 로그인한다(관리자 MFA 필수).
3. 관리자가 임직원을 초대한다(CSV 일괄 초대).
4. 서버가 토큰의 `tenant_id`·`role` 클레임을 검증해 요청 컨텍스트에 고정하고, `withTenant`가 이를 DB 세션 변수로 건다(ADR-005).

## 구현 구조 (`src/lib/auth/`)
- `types.ts`: `Session`, `ROLES`(operator·admin·any), `normalizeSession` — 모르는 역할 거부, 테넌트 역할은 UUID 테넌트 필수, 운영자의 테넌트 값은 무시.
- `provider.ts`: `AuthProvider { name; verify(token) → Session | null }`. 어댑터 `dev.ts`(HMAC 서명 쿠키, 8시간, 비밀은 `SESSION_SECRET` 또는 `data/tmp` 개발용 파일)와 `cognito.ts`(jose JWKS로 RS256 ID 토큰 검증: 발급자·앱 클라이언트 대상·`token_use=id`·만료, 역할·테넌트는 `custom:role`·`custom:tenant_id`).
- `index.ts`: `getProvider()`(`AUTH_PROVIDER`, 비우면 개발에서만 dev), `getSession()`(쿠키 `nav_session`), `requireSession(roles)` → `AuthRequiredError`·`ForbiddenError`, `sessionToCtx`.
- `guard.tsx`: `defineAction(name, roles, fn, deny)`·`definePage(name, roles, fn)`와 공개용 짝. 이름·역할을 `ACTION_REGISTRY`·`PAGE_REGISTRY`에 등록해 테스트가 역할 표와 대조한다.
- 로그인 화면(`/login`): 개발 공급자일 때만 동작하는 역할·테넌트 선택 폼. 로그인·로그아웃은 `audit_events`(`auth.login`·`auth.logout`)에 남는다. 쿠키는 httpOnly·SameSite=Lax(운영 쿠키는 Secure 추가 — Cognito 흐름 구현 때).
- 설정: `.env.example`의 `AUTH_PROVIDER`·`SESSION_SECRET`·`ENABLE_LOCAL_PATH_INGEST`(Cognito 값은 DN-3 이후).

## Session·Token 관리
- 앱 내 로그인 폼(Cognito 연동). 액세스 토큰 1시간, 리프레시 30일, 관리자는 리프레시 7일.
- 로그아웃·역할 변경·해지 시 리프레시 토큰을 폐기한다. 미납 처리(읽기 전용·로그인 차단)는 BILLING.md.
- 토큰·세션 값은 로그에 남기지 않는다.

## Roles & Permissions
| 권한 | member | tenant_admin | cm_operator |
|---|---|---|---|
| 문의·FAQ·콘텐츠 열람 | ✓ | ✓ | ✓(모든 테넌트) |
| 라이브러리·사례 등록(개인 범위) | ✓ | ✓ | |
| 부서·전사 승격 승인 | | ✓ | |
| 사용량 대시보드 | | ✓ | ✓ |
| 사용자 초대·역할 변경 | | ✓ | ✓ |
| 고객사(사내) FAQ 작성·게시 (`/app/admin`, `tenantFaqAction`) | | ✓ | ✓(미리보기 — 테넌트가 없어 게시는 거부) |
| 사내 컨텍스트 — 규칙·용어 작성·개정·폐기 (`/app/admin`, `tenantContextAction`·`tenantContextRetireAction`) | 읽기만(답변 카드) | ✓ | ✓(테넌트가 없으면 거부) |
| 담당자 확인 대기 질문 응답·폐기 (`/app/admin`) | | ✓ | ✓ |
| 테넌트 설정 — 답변 엔진·AI 월 상한 (`/tenants`, `setTenantEngineAction`·`setTenantAiLimitAction`) | | | ✓ |
| 문의창구·확정 FAQ (`/app`·`/app/faq`) | ✓ | ✓ | ✓(공용만) |
| 공용 콘텐츠 검수·승격 | | | ✓ |
| 재확인 해소·개정(공용 FAQ) | | | ✓ |
| 테넌트 개설·구독·키 폐기 | | | ✓ |
| 에스컬레이션 응답 | | | ✓ |
| 삭제·오프보딩 승인 | | | ✓(사람 승인, P2) |

## v2 SSO
- Cognito에 테넌트별 SAML/OIDC IdP(Okta, Entra ID, Google Workspace). 이메일 도메인으로 IdP를 고르고 JIT 프로비저닝으로 첫 로그인에 member를 만든다.

## 테스트 (`tests/auth.test.ts`, 28건 + 역할 표에 고객 화면 3개·액션 2개 + S1 `/tenants`·액션 2개)
- 게이트 검사(G1): `"use server"` 파일의 export가 전부 래퍼 상수인지, 모든 `page.tsx`가 `definePage`인지, `route.ts`가 없는지 소스를 스캔. 변이 검증: 페이지에서 래퍼를 빼면 실패함을 확인했다.
- 역할 검사: 등록된 액션 24개·페이지 9개의 역할이 테스트 안의 역할 표와 정확히 일치해야 통과(역할을 바꾸면 표·`API.md`도 같이 바꾼다). 실제 액션 호출로 세션 없음→로그인, 임직원·고객 관리자→거부도 확인.
- 공급자 검사: 서명 위조·만료·운영 거부(dev), 잘못된 키·발급자·대상·만료·`token_use`·역할 누락·`alg=none`(Cognito).
- 로컬 경로 입력은 운영에서 플래그와 무관하게 꺼진다(G2).
- 교차 테넌트: 테넌트 A 세션이 B의 행을 못 읽고 못 쓴다(TEST.md).

## Related Docs
- [DB.md](DB.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [adr/README.md](adr/README.md)
