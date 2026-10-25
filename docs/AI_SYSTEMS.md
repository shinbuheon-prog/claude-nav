# AI_SYSTEMS — claude-nav

## Purpose
두 가지 AI 흐름을 정의한다. 문의창구(F1)는 출처 있는 답변만 내고, 자산화 파이프라인(F6)은 문서를 Q&A로 분해한다.

## Current State (2026-10-17, 실측)
- 구현됨: F6 분해(`ai/decompose.ts`)·F1 생성(`ask/answer.ts`) 코드와 인용 검증기. **AI 실호출은 크레딧 부족으로 검증하지 못했다.** FAQ 직반환 경로는 검증됨.
- 검색은 어휘 검색(`pg_trgm`)뿐이고 **임베딩은 코드에서 쓰지 않는다**(테이블만 있음). 골든 세트로 재현율을 먼저 측정하고 도입을 결정한다(ADR-003).
- **B4 완료(2026-10-18)**: 모든 AI 호출은 `src/lib/ai/run.ts`의 `callStructured` 한 곳을 거친다(제공자 선택 → 한도 검사 → 호출 → 계량). 기능 코드(분해·답변)는 프롬프트와 출력 스키마(도구 정의)만 알고 제공자·모델 ID는 모른다. 전역 파일 장부는 없어지고 `ai_usage_daily`·`model_prices`·`tenant_entitlements`가 대신한다. 자세한 구조는 [ARCHITECTURE.md](ARCHITECTURE.md) §6.
- 제공자: `anthropic`(내부 v0·평가 전용, 실동작) · `bedrock`(Converse API, **미검증 — 접근 권한 확보 전, 요청·응답 변환만 가짜 클라이언트로 계약 테스트**, DN-4) · `fake`(시험용). 운영에서는 `AI_PROVIDER` 지정이 필수이고 anthropic은 `AI_ALLOW_DIRECT_ANTHROPIC=1` 없이는 거부된다.
- **결정(ADR-003)**: AI 호출을 제공자 인터페이스(`answer`·`decompose`·`embed`) 뒤로 옮기고, v1 고객 경로는 Bedrock 지역 엔드포인트가 기본이다. Anthropic 직접 호출은 내부 v0·평가 전용이며 **고객 경로에는 폴백이 없다**(장애·상한 시 FAQ 직반환과 "확인 필요"). 프롬프트는 `ref/prompts/`에 둔다.

## 모델
- 기본(설계): Claude via Amazon Bedrock. 추론 범위는 엔드포인트 종류(글로벌·지역)로 정하며, 거주 요건이 있으면 지역 엔드포인트로 고정한다. 모델 ID는 환경변수로 두고 코드에 박지 않는다.
- 현재(v0) 구현은 Anthropic API 직접 호출이다(`src/lib/ai/client.ts`, `ANTHROPIC_API_KEY`). Bedrock 호출은 미구현이며, 전환 전 위치 답변 기준은 [SECURITY_REGION.md](SECURITY_REGION.md) 4장 (2026-10-17, DOC_CONFLICT).
- 분해·요약 같은 대량 작업은 Haiku급, 답변 생성은 Sonnet급, 검수 보조는 Opus급으로 나눈다.
- 임베딩: Bedrock 제공 임베딩 모델(1024차원). 모델 바꾸면 전체 재임베딩이므로 `embedding_model` 열에 기록.

## F1 문의창구 RAG
**S1(2026-10-24, ADR-013)**: "검색 → 생성"은 답변 엔진 인터페이스 `src/lib/answer/`(`AnswerEngine { search; generate; sync; purge; ready }`) 뒤에 있고, 테넌트별 `tenant_entitlements.answer.engine`(own 기본 · storm은 S2 어댑터 뒤)으로 고른다. 캐시(엔진 포함 키)·직반환 판정·수화(RLS로 content 다시 읽기)·공통 인용 검증(`groundSentences`, content id 기준)·시효/등급·저장은 `src/lib/ask/ask.ts` 공통이다. 엔진이 없거나 실패하면 다른 엔진으로 넘어가지 않고 캐시·"확인 필요"(`engine_unavailable`)로만 답한다. 아래 1~4는 own 어댑터 기준.
**F11 고객사 운영 컨텍스트(2026-10-25, ADR-015, v1 용어·규칙)**: `src/lib/tenant/context.ts`. 관리자가 `/app/admin`에 적은 규칙·용어(·결정·담당자)는 검색 후보가 아니라 **생성의 전제**다 — `ask`가 질문과 겹치는 레코드 상위 5건(≤1,500자, 규칙 가중)을 "사내 컨텍스트" 블록으로 사용자 프롬프트 맨 앞에 넣고(시스템 규칙: 해석은 사내 컨텍스트 우선, 사실·수치는 번호 후보에서만, 컨텍스트는 인용 금지), 결과에 "사내 규칙·용어" 카드로 함께 보인다. 인용·등급·캐시 키에는 영향이 없다(캐시 키는 질문·플랜·엔진). 용어의 synonyms·english는 `tenantGlossaryTokens`로 그 테넌트의 Gold·공식 청크 검색 토큰에 합쳐진다(`EngineContext.extraTokens`). 답을 못 하는(unanswerable) 결과에는 카드를 붙이지 않는다. 토큰 비용: 레코드 선정은 DB·순수 함수라 AI 호출이 없고, 생성이 일어날 때만 블록 길이만큼 입력 토큰이 는다.
1. 질문 수신 → 테넌트 FAQ 전문검색. 유사도 임계값 넘으면 FAQ를 그대로 반환(출처 = FAQ ID).
2. 아니면 후보 검색: 공용 contents + 자기 테넌트 contents에서 후보 20 → 컨텍스트 8. **현재 구현은 어휘 검색(`pg_trgm` 제목 유사도 + 토큰 일치 + 최신성)이며**, 벡터 검색(official_docs 포함)은 골든 세트로 재현율을 측정한 뒤 도입 여부를 정한다(ADR-003).
3. 생성 프롬프트에 규칙 명시: 인용 번호 [1]~[n]을 문장마다 붙인다. 근거가 없으면 "확인이 필요합니다"로 끝내고 `needs_review`로 저장.
4. 응답 후처리: 인용 번호 ↔ 출처 매핑 검증. 매핑되지 않은 인용이 있으면 답변을 폐기하고 `needs_review`.
5. 시효 정보 포함 자산은 `valid_from`을 답변 하단에 표시.

## F6 자산화 파이프라인
1. 업로드(S3) → 작업자 `ingest.parse`(격리된 컨테이너)가 페이지 텍스트 + 가장 큰 글자(= 제목)로 분해.
2. 페이지별로 "이 페이지가 답하는 질문"을 1~3개 생성, 답은 페이지 원문 요약. 출처 페이지 번호 보존.
3. 고객사명·담당자명·금액 마스킹 후보 자동 표시. 검수자가 확정.
4. 시효 판정: 단가·한도·모델명이 보이면 `needs_validity_tag` 플래그.
5. 검수 통과 → contents(status=published, tenant_id NULL).

## 공식 문서 수집
- **코퍼스(ADR-014, 2026-10-25 ① 완료)**: 발견 후보(`official_doc_candidates`)를 운영자가 자산 화면에서 채택하면 `official_docs`(코드 `S-###`, tier listed, watch)가 되고 즉시 기준선을 수집한다(`docs.check` 작업 `only`). 자동 분류(`classifyCandidate`)는 구역·키워드로 제안만. ② 완료(2026-10-25): `chunk.ts`가 헤딩 섹션(≤1,200자, 코드 블록·표 보존)으로 나눠 `official_doc_chunks`(tsv·trigram)에 넣고 `docs.index` 작업이 변경 문서만 다시 만든다. ③ 완료(2026-10-25): own `search`가 Gold 후보와 공식 청크 후보(`retrieveOfficial`: heading trigram·토큰 일치·tsv rank, 영문 키워드 중심 — 한국어 질문은 임베딩 전까지 약함)를 함께 돌려주고, 공통 층이 kind별로 수화한다. 직반환은 Gold만, 컨텍스트는 Gold 8 + 공식 4, 공식 청크만 인용한 답은 등급 D(C 아래)에 "공식 문서 발췌만 근거" 문구, 출처에는 발췌 300자(`OFFICIAL_EXCERPT_CHARS`)·헤딩 경로·원문 링크(#앵커)만. 문서가 바뀌어 청크가 교체되면 옛 D 답 캐시는 무효. ④ 완료(2026-10-25): D 등급 답은 `registerOfficialCandidate`가 공용 Silver 후보(가상 자산 "공식 문서 자동 후보(문의창구)", draftBy claude, meta.auto{inquiryId·cacheKey·refs})로 자동 등록 — 하루 20건(`AUTO_CANDIDATE_DAILY_CAP`), 같은 정규화 질문 하루 1회, 마스킹·시효 감지 적용, 자동 게시 없음. 승인하면 refs의 문서 코드가 officialRefs 기본값. ⑤(2026-10-25): 골든 20문항 실측 — Gold 재현율 @1 10/11, 공식 청크는 영어 질문 4/4·**한국어 질문 1/4(미검출 3)**. 교차 언어 검색이 없으면 공식 코퍼스가 한국어 질문에 닿지 않는다 → `docs/golden/EMBEDDING_DECISION_2026-10-25.md`(어휘 사전 먼저, 임베딩은 DN-4 뒤). **A안 적용(2026-10-25)**: `src/lib/ask/glossary.ts` 한→영 검색어 사전 + 라틴 단어 OR 전문검색 → 공식(한국어) @5 1/4 → 4/4, 미검출 0, Gold 후퇴 없음. 임베딩은 54문항 뒤 재측정. 다음: Silver 자동 등록 → ⑤ 골든 20문항.
- 허용 도메인 목록(support.claude.com, docs.claude.com, anthropic.com/trust 등)만.
- 본문은 저장하되 사용자에게는 요약 + 링크만 노출. 원문 통째 표시 금지.
- 변경 감지는 content_hash. 바뀐 문서를 인용한 공용 FAQ에 "재확인 필요" 표시.

## 평가
- 골든 세트: 파일럿 고객사 FAQ 15문항 + 당사 영업이 뽑은 30문항(R1-7, 76문항 승인 뒤). 정답·필수 출처 포함. **지금은 하네스 `npm run golden`이 가짜 FAQ 10문항(`docs/golden/`)으로 엔진별 출처 누락·기대 적중·지연·비용을 실측하고, 사람 판정은 CSV로 합친다(Q116·Q117).** 리팩터 전후 잠금 비교(Q118)는 2026-10-24 10/10 동일.
- 릴리스마다 출처 누락률, 정확도, needs_review 비율을 기록(`docs/TEST.md`).

## Related Docs
- [ref/prompts/README.md](ref/prompts/README.md) · [DB.md](DB.md) · [API.md](API.md)
