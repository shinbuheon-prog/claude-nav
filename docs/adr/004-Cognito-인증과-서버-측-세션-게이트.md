# ADR-004 — Cognito 인증과 서버 측 세션 게이트

- 상태: **채택** (2026-10-17, grill-spec 라운드 1, Q90)
- 열린 항목: 없음

## 배경
현재 모든 페이지와 Server Action이 무인증이다. 서버 배포 시 즉시 결함이다.

## 결정
Cognito 사용자 풀, 이메일 초대, 관리자 MFA 필수. 모든 Server Action과 페이지의 시작에서 서버가 세션과 역할을 검사하는 함수(`requireSession(roles)`)를 호출한다. 개발용 우회(로컬 인증 공급자)는 운영 빌드에서 제거한다. 로컬 경로 입력 기능(`ingestPathAction` 등)은 개발 전용 플래그 뒤로 보내고 운영 빌드에서 제거한다. SSO는 v2.

## 결과(파급)
- 인증 공급자 어댑터를 두어 로컬 개발이 Cognito 없이 가능해야 한다.
- 모든 action·page에 게이트가 있는지 자동 테스트로 검사한다(G1).

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`
