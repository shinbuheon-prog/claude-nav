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
