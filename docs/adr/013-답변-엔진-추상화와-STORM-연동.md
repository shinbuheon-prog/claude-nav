# ADR-013 — 답변 엔진 추상화와 STORM 연동 (2트랙)

- 상태: **채택** (2026-10-23, Q99~Q107 모두 권장안 채택 — [STORM_DIRECTION.md](../STORM_DIRECTION.md) §6)
- 열린 항목: Q102(STORM 안의 Claude 가용성), Q103(사업 모델), Q104(데이터 위치·DPA), DN-1

## 배경
사이오닉AI가 당사 설계안(2026.10.20)을 바탕으로 STORM 플랫폼 위에 파트너 PoC(문의창구·확정 FAQ·자료 등록·검수함)를 만들었다. STORM은 파싱·RAG·채널 연동·로그·권한을 제공하지만, 사람 승인 게이트·공식 문서 감시·Claude Enterprise Analytics·테넌트 과금·시효/플랜 규칙은 없다. 지금 claude-nav의 F1은 자체 검색(pg_trgm)·직반환·Bedrock 생성·인용 검증으로 동작한다.

## 결정
"질문 → 검색 → 답변 생성"을 **답변 엔진 인터페이스** `AnswerEngine { sync(변경분); ask(질문, 테넌트); purge(테넌트) }` 뒤로 옮기고, 어댑터 `own`(현재 구현)과 `storm`(STORM API)을 둔다. 테넌트별 `tenant_entitlements.answer.engine`으로 고르며 기본은 `own`이다. 다음은 엔진과 무관하게 claude-nav가 한다: Gold의 소유와 승인(사람만, DB 트리거), 캐시, **인용 검증(출처를 Gold content id로 되매핑, 매핑 안 되는 문장 폐기, 전부 폐기면 "확인 필요")**, 시효·플랜 문구, 신뢰 등급, 계량(`ai_usage_daily.source`)과 한도, 공식 문서 재확인, 오프보딩 삭제(STORM 지식 포함). 폴백은 없다 — STORM 장애·한도면 그 테넌트는 캐시·직반환만 동작한다. STORM 지식은 게시된 Gold의 사본이며 동기화 작업이 게시·폐기·개정을 반영한다. STORM 사용은 하위처리자 고지·DPA 반영과 골든 세트 비교 통과 뒤 테넌트 단위로 켠다.

## 대안
- STORM 전면 채택: 개발량은 줄지만 리전·온프렘·모델 요건이 맞지 않는 고객을 받을 수 없고, 가격·SLA 의존이 생긴다.
- 독자 노선: 검색 품질(임베딩·리랭크)을 직접 올려야 하고 파트너·일본 접점을 잃는다.

## 결과(파급)
- `src/lib/ask/ask.ts`의 검색·생성 부분을 `src/lib/answer/`로 옮기고 공통 후처리만 남긴다(동작 동일, 기존 테스트 통과가 조건).
- 새 작업 종류 `storm.sync`·`storm.purge`, 비밀 `storm/<테넌트 id>`, 아웃바운드 허용 호스트, `/readyz` engine 검사, SECURITY_REGION 5층 표에 "답변 엔진" 층.
- 골든 세트 비교 하네스로 엔진별 출처 누락·오답·지연·비용을 실측해 켤지 정한다(P5).
- STORM 측 로그(대화 원문)는 당사 로그 규칙 밖이므로 처리방침·DPA·보존 기간에 적는다.

## 관련
- `docs/STORM_DIRECTION.md`, `docs/AI_SYSTEMS.md`, `docs/SECURITY_REGION.md`, ADR-003(폴백 없음)·010(계량)·011(오프보딩)
