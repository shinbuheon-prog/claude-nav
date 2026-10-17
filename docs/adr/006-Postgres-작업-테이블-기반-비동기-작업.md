# ADR-006 — Postgres 작업 테이블 기반 비동기 작업

- 상태: **채택** (2026-10-17, grill-spec 라운드 1, Q92)
- 열린 항목: 없음

## 배경
문서 확인·Analytics 수집·파싱·AI 분해가 요청 안에서 돌고, 스케줄은 로컬 작업 스케줄러에 의존한다.

## 결정
Postgres `jobs` 테이블(`FOR UPDATE SKIP LOCKED`)과 작업자 프로세스, EventBridge Scheduler 일 1회 트리거로 간다. 작업 종류는 `docs.check`·`analytics.collect`·`ingest.parse`·`ai.decompose`·`retention.purge`. 3회 지수 백오프 재시도, 실패는 상태와 알림으로 남긴다. "지금 수집" 같은 버튼은 작업을 등록하고 진행 상황을 보여 준다. 큐 인터페이스를 분리해 규모가 커지면 SQS로 교체할 수 있게 한다.

## 결과(파급)
- 작업은 멱등이어야 한다(수집기·감시기는 이미 upsert 기반).
- 중복 실행 방지(작업 키 잠금)와 장기 작업의 하트비트가 필요하다.

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`

## 구현 결과 (B3, 2026-10-18)
- `jobs` 테이블(RLS 분류 B)·큐·작업자·핸들러 3종(`docs.check`·`analytics.collect`·`ai.decompose`)·일 1회 스케줄 진입점. 구조와 규칙은 [ARCHITECTURE.md](../ARCHITECTURE.md) §5.
- 판단: ① `ingest.parse`는 파일이 로컬 디스크에 있어 저장소 추상화(B5) 없이는 작업으로 옮길 수 없어 B5로 미룬다(파싱은 요청 안에서 수 초). `retention.purge`는 B6. ② 핸들러가 "처리했으나 실패"(`ok:false`)를 돌려주면 재시도하지 않는다 — 키 거부·연속 실패 건너뜀은 다시 해도 같기 때문. ③ 로컬 작업 스케줄러가 부르는 `docs:check`·`analytics:collect`는 "작업 등록 + 같은 프로세스에서 즉시 처리"로 바뀌어 기존 등록 명령이 그대로 동작한다. 운영에서는 `jobs:schedule`(EventBridge) + 상시 작업자가 같은 일을 한다.
- 발견: 페이지 아래의 서버 컴포넌트는 `runAs` 컨텍스트 밖에서 렌더링된다(B1의 "컨텍스트 없으면 오류"가 즉시 잡아 줬다). DB 읽기는 페이지 함수에서 하고 props로 넘긴다 — `CLAUDE.md`에 규칙으로 추가.
