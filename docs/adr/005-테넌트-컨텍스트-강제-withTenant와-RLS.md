# ADR-005 — 테넌트 컨텍스트 강제: withTenant와 RLS

- 상태: **채택** (2026-10-17, grill-spec 라운드 1, Q91)
- 열린 항목: 없음

## 배경
`DATABASE_URL`이 `app.role=cm_operator`로 고정되어 RLS가 사실상 꺼져 있고, 정책은 6개 테이블에만 있으며, `SET LOCAL`은 한 곳(역할 하드코딩)이다.

## 결정
① 앱 DB 역할은 RLS를 우회할 수 없는 비소유자로, 마이그레이션 역할은 분리한다. ② 모든 DB 접근은 `withTenant(ctx, fn)` 래퍼(트랜잭션 + `SET LOCAL app.tenant_id/app.role`)로만 하고 `prisma.*` 직접 호출은 린트로 금지한다. ③ 모든 테넌트 테이블에 `tenant_id`를 필수로 하고 정책을 마이그레이션 파일에 넣는다. ④ 자동 교차 테넌트 테스트를 릴리스 게이트로 두며, 정보 스키마에서 테이블 목록을 읽어 정책이 없는 테이블이 생기면 실패한다. ⑤ 운영자(cm_operator) 경로는 서버가 검증한 역할로만 열고 접근을 감사 로그에 남긴다.

## 결과(파급)
- 기존 호출부 전체를 래퍼로 옮기는 리팩터링이 필요하다. 기능이 늘기 전인 지금이 가장 싸므로 **다음 구현 작업으로 우선 수행**한다.
- 커넥션 풀과 `SET LOCAL`의 상호작용(트랜잭션 단위만 허용)을 설계에 반영한다.

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`
