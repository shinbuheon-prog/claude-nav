# ADR-009 — 환경·릴리스·CI·DB 변경 규칙

- 상태: **채택** (2026-10-17, grill-spec 라운드 2, Q95)
- 열린 항목: 없음

## 배경
환경과 배포 절차가 미정이고, GitHub Actions는 2026-11-01까지 정지다.

## 결정
환경은 local·staging·prod. main 병합 → staging 자동 배포, prod는 태그 + 수동 승인. 게이트는 lint·타입·단위·DB 통합(교차 테넌트 포함)·빌드·`npm audit`(high 이상 차단)·마이그레이션 드라이런·이미지 스캔. 11월 1일 전에는 같은 게이트를 `npm run verify` 한 줄로 로컬에서 돌린다. DB 변경은 expand → 배포 → contract 두 단계, 마이그레이션은 배포 앞 단계에서 별도 실행하고 실패하면 배포를 멈춘다. 롤백은 직전 이미지(DB는 전진만). `CHANGELOG`를 두고 고객 영향 변경은 5영업일 전에 공지한다. 의존성은 분기 1회 점검, Prisma·Next 메이저는 별도 릴리스.

## 결과(파급)
- `verify` 스크립트와 CI 파일이 같은 단계를 가리키도록 한 곳에서 정의한다.
- 마이그레이션이 전진만이므로 호환 유지 규칙(DB.md)을 어기면 롤백이 불가능하다.

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`
