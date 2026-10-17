# ADR-003 — AI 제공자 인터페이스와 Bedrock 기본 경로

- 상태: **채택** (2026-10-17, grill-spec 라운드 1, Q89)
- 열린 항목: DN-4

## 배경
문서(AI_SYSTEMS)는 Bedrock 기본, 코드는 Anthropic API 직접 호출이라 위치 답변이 충돌한다(SECURITY_REGION DOC_CONFLICT, D-1~D-4).

## 결정
AI 호출(답변 생성·분해·임베딩)을 **제공자 인터페이스** 뒤로 숨긴다. v1 고객 경로의 기본은 Bedrock 지역 엔드포인트이고, Anthropic API 직접 호출은 내부 v0와 평가 전용이다. 고객 경로에는 폴백을 두지 않으며 장애 시 FAQ 직반환과 "확인 필요"로만 동작한다. 임베딩 도입은 골든 세트로 어휘 검색 재현율을 먼저 측정한 뒤 결정한다. 거주 요건이 있는 고객은 Bedrock 전환 전에는 받지 않는다.

## 결과(파급)
- 제공자별 어댑터(Anthropic, Bedrock)와 계약 테스트가 필요하다. Bedrock 어댑터 검증에는 Bedrock 접근 권한이 있는 AWS 계정이 필요하다(DN-4).
- 위치 표준 답변은 경로가 확정된 뒤에만 쓴다(SECURITY_REGION).

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`
