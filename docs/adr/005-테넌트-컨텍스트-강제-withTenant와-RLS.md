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

## 구현 결과 (2026-10-18, B1 완료)
- **`withTenant`는 `src/lib/tenancy`의 `db`·`runAs`·`db.$transaction`으로 구현**했다. 컨텍스트(역할·테넌트·행위자)는 `AsyncLocalStorage`로 요청 안에서 전파되고, `db.model.op()` 한 번마다 `SET LOCAL`이 걸린 짧은 트랜잭션으로 실행되며, 여러 질의를 묶으려면 `db.$transaction(async (tx) => …)`(열릴 때 한 번 설정, 중첩하면 이어 씀). **컨텍스트 없이 `db`를 쓰면 빈 결과가 아니라 오류**다. 배열 형태 `$transaction([…])`은 지원하지 않는다(원자성이 깨지므로 함수 형태로 바꿨다).
- 역할은 `member`·`tenant_admin`·`cm_operator`·`system` 네 가지다. `system`은 **테넌트로 한정하면 그 테넌트만**, 테넌트 없이 쓰면 전 테넌트 배치(공식 문서 확인 등)로 동작한다. 판정 함수 `app_row_visible`·`app_can_write_meta`는 마이그레이션 `b1_tenancy`에 있고, `app_set_policies`로 새 테이블의 분류를 건다. 각 테이블의 분류는 `src/lib/tenancy/classes.ts`.
- 세션의 테넌트를 `tenant_id` 기본값(`app_tenant_id()`)으로 삼아, 테넌트 세션이 `tenant_id`를 빠뜨려도 자기 테넌트로 들어가고 운영자(테넌트 없음)는 공용(NULL)이 된다.
- 앱 역할 `claude_nav_app`은 슈퍼유저·BYPASSRLS가 아니고 소유자도 아니다. 마이그레이션은 별도 역할·`npm run db:migrate`로만 실행한다. 원시 Prisma 클라이언트 import는 ESLint가 막는다.
- 검증: 자동 교차 테넌트 테스트 17건(모든 테이블 열거·분류·정책, 읽기·쓰기·교차 삭제, P2 트리거)을 변이 테스트로 확인했다(정책 개방·RLS 해제·BYPASSRLS 부여 시 각각 실패). 빈 DB 마이그레이션 드라이런 통과(정책 104개, 드리프트 없음).
- **남은 갭**: `requestContext()`는 아직 세션 없이 운영자를 돌려준다(B2에서 세션 검증으로 교체, 게이트 G1). 그 전에는 서버 배포 금지.
