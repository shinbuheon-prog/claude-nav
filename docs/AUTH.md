# AUTH — claude-nav

## Purpose
세 역할을 한 앱에서 나눈다. v1은 이메일 초대, v2는 고객사 SSO.

## Current State
- 설계 초안.

## Auth Flow
1. CM 운영자가 테넌트를 만들고 관리자 이메일을 초대한다.
2. Cognito가 초대 메일을 보낸다. 관리자는 비밀번호 설정 후 로그인.
3. 관리자가 임직원을 초대한다(CSV 일괄 초대 지원).
4. 로그인 토큰의 커스텀 클레임 `tenant_id`, `role`을 서버가 읽어 세션 변수로 넣는다.

## Session·Token 관리
- Cognito Hosted UI 대신 앱 내 로그인 폼(Amplify Auth 라이브러리).
- 액세스 토큰 1시간, 리프레시 30일. 관리자는 리프레시 7일.
- 서버 컴포넌트에서 토큰 검증 후 `tenant_id`를 요청 컨텍스트에 고정.

## Roles & Permissions
| 권한 | member | tenant_admin | cm_operator |
|---|---|---|---|
| 문의·FAQ·콘텐츠 열람 | ✓ | ✓ | ✓(모든 테넌트) |
| 라이브러리·사례 등록(개인 범위) | ✓ | ✓ | |
| 부서·전사 승격 승인 | | ✓ | |
| CSV 업로드·대시보드 | | ✓ | ✓ |
| 사용자 초대·역할 변경 | | ✓ | ✓ |
| 고객사 FAQ 작성 | | ✓ | |
| 공용 콘텐츠 검수·승격 | | | ✓ |
| 테넌트 개설·구독 | | | ✓ |
| 에스컬레이션 응답 | | | ✓ |

## v2 SSO
- Cognito User Pool에 테넌트별 SAML/OIDC IdP를 붙인다(Okta, Entra ID, Google Workspace).
- 이메일 도메인으로 IdP를 고른다. JIT 프로비저닝으로 첫 로그인 시 member 생성.

## Related Docs
- [DB.md](DB.md) · [ARCHITECTURE.md](ARCHITECTURE.md)
