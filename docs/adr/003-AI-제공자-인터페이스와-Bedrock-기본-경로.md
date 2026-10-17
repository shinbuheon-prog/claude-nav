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

## 구현 결과 (B4, 2026-10-18)
- 인터페이스는 `answer`·`decompose`·`embed`가 아니라 **하나의 구조화 호출**(`structured`: 프롬프트 + 도구 정의 → 도구 입력 + 토큰 수)로 정했다. 분해·답변이 모두 "도구 호출로 스키마를 강제"하는 같은 형태라서 어댑터가 얇아지고, 새 용도(임베딩 등)는 필요할 때 인터페이스에 더한다. 프롬프트·출력 스키마는 기능 코드(`ai/decompose.ts`, `ask/answer.ts`)에 남는다.
- 어댑터: anthropic(실동작), bedrock(Converse API, 미검증 — DN-4), fake(계약 기준). 어댑터 계약 테스트(`tests/ai.test.ts`)가 같은 계약을 fake와 bedrock에 적용한다. 실제 AWS·Anthropic 호출 계약 테스트는 접근 권한·크레딧이 생기면 추가.
- 폴백 없음은 코드 구조로 보장한다: 선택은 환경 변수 하나, 호출 실패 시 다른 어댑터를 시도하는 코드 경로가 없고, 답변 경로는 한도·장애를 "확인 필요"로 끝낸다.
- 운영 안전장치: 운영에서 `AI_PROVIDER` 미지정·fake는 거부, anthropic은 명시 허용(`AI_ALLOW_DIRECT_ANTHROPIC=1`)이 있어야 한다.
