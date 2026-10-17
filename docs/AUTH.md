# AUTH — claude-nav

## Purpose
세 역할을 한 앱에서 나눈다. v1은 이메일 초대 + MFA, v2는 고객사 SSO. 결정: [ADR-004](adr/004-Cognito-인증과-서버-측-세션-게이트.md).

## Current State (2026-10-17, 실측)
- **인증 없음.** `src/app/actions.ts`의 Server Action 22개와 모든 페이지가 무인증이고 미들웨어가 없다. 사용자는 상수 `OPERATOR`(`src/lib/operator.ts`).
- 로컬 경로를 입력받아 파일을 읽는 기능(`ingestPathAction`·`importQa76Action`·`importOfficialAction`)이 있다. 서버에서는 임의 파일 읽기가 되므로 운영 빌드에서 제거한다.
- → 서버 배포 전에 B2에서 해결(게이트 G1·G2).

## 원칙
1. **서버가 판단한다.** 역할·테넌트는 서버가 토큰을 검증해 얻는다. 클라이언트가 보낸 값(폼 필드, 쿼리)으로 정하지 않는다.
2. **모든 진입점에 게이트.** 모든 Server Action과 페이지는 시작에서 `requireSession(roles)`를 호출한다. 게이트가 없는 진입점은 자동 테스트가 찾아 실패시킨다(`actions.ts`의 export를 열거해 검사).
3. **운영 경로도 같은 문을 쓴다.** `cm_operator`도 로그인해야 하고 접근은 `audit_events`에 남는다.
4. **개발 우회는 운영에 없다.** 로컬 인증 공급자는 개발 빌드에만 존재하며 운영 빌드에서 코드가 제거된다.
5. 승인(게시)·테넌트 개설·삭제는 사람만(P2). 시스템 역할은 게시할 수 없다(DB 트리거).

## Auth Flow (v1)
1. 운영자가 테넌트를 만들고 관리자 이메일을 초대한다.
2. Cognito가 초대 메일을 보낸다. 관리자는 비밀번호와 **MFA**를 설정한 뒤 로그인한다(관리자 MFA 필수).
3. 관리자가 임직원을 초대한다(CSV 일괄 초대).
4. 서버가 토큰의 `tenant_id`·`role` 클레임을 검증해 요청 컨텍스트에 고정하고, `withTenant`가 이를 DB 세션 변수로 건다(ADR-005).

## 구현 구조
- `AuthProvider` 인터페이스: `verify(request) → { userId, tenantId, role } | null`. 어댑터는 `dev`(로컬)와 `cognito`.
- `requireSession(roles?)`: 세션이 없으면 로그인으로 보내고, 역할이 모자라면 거부. 결과 컨텍스트를 `withTenant`에 넘긴다.
- Server Action은 `defineAction(roles, handler)` 같은 한 겹으로 감싸 게이트 누락을 구조적으로 막는다.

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
| 고객사 FAQ 작성 | | ✓ | |
| 공용 콘텐츠 검수·승격 | | | ✓ |
| 재확인 해소·개정(공용 FAQ) | | | ✓ |
| 테넌트 개설·구독·키 폐기 | | | ✓ |
| 에스컬레이션 응답 | | | ✓ |
| 삭제·오프보딩 승인 | | | ✓(사람 승인, P2) |

## v2 SSO
- Cognito에 테넌트별 SAML/OIDC IdP(Okta, Entra ID, Google Workspace). 이메일 도메인으로 IdP를 고르고 JIT 프로비저닝으로 첫 로그인에 member를 만든다.

## 테스트
- 게이트 검사: 모든 action·page가 세션 없이 거부된다(G1).
- 역할 검사: 역할 표의 칸마다 허용·거부 케이스.
- 교차 테넌트: 테넌트 A 세션이 B의 행을 못 읽고 못 쓴다(TEST.md).

## Related Docs
- [DB.md](DB.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [adr/README.md](adr/README.md)
