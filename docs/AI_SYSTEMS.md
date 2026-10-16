# AI_SYSTEMS — claude-nav

## Purpose
두 가지 AI 흐름을 정의한다. 문의창구(F1)는 출처 있는 답변만 내고, 자산화 파이프라인(F6)은 문서를 Q&A로 분해한다.

## Current State
- 설계 초안. 프롬프트는 `ref/prompts/`에 둔다.

## 모델
- 기본: Claude via Amazon Bedrock, 앱과 같은 리전(환경 변수). 모델 ID는 환경변수로 두고 코드에 박지 않는다.
- 분해·요약 같은 대량 작업은 Haiku급, 답변 생성은 Sonnet급, 검수 보조는 Opus급으로 나눈다.
- 임베딩: Bedrock 제공 임베딩 모델(1024차원). 모델 바꾸면 전체 재임베딩이므로 `embedding_model` 열에 기록.

## F1 문의창구 RAG
1. 질문 수신 → 테넌트 FAQ 전문검색. 유사도 임계값 넘으면 FAQ를 그대로 반환(출처 = FAQ ID).
2. 아니면 벡터 검색: official_docs + 공용 contents + 자기 테넌트 contents. 상위 8개.
3. 생성 프롬프트에 규칙 명시: 인용 번호 [1]~[n]을 문장마다 붙인다. 근거가 없으면 "확인이 필요합니다"로 끝내고 `needs_review`로 저장.
4. 응답 후처리: 인용 번호 ↔ 출처 매핑 검증. 매핑되지 않은 인용이 있으면 답변을 폐기하고 `needs_review`.
5. 시효 정보 포함 자산은 `valid_from`을 답변 하단에 표시.

## F6 자산화 파이프라인
1. 업로드 → Lambda 분해(페이지 텍스트 + 가장 큰 글자 = 제목).
2. 페이지별로 "이 페이지가 답하는 질문"을 1~3개 생성, 답은 페이지 원문 요약. 출처 페이지 번호 보존.
3. 고객사명·담당자명·금액 마스킹 후보 자동 표시. 검수자가 확정.
4. 시효 판정: 단가·한도·모델명이 보이면 `needs_validity_tag` 플래그.
5. 검수 통과 → contents(status=published, tenant_id NULL).

## 공식 문서 수집
- 허용 도메인 목록(support.claude.com, docs.claude.com, anthropic.com/trust 등)만.
- 본문은 저장하되 사용자에게는 요약 + 링크만 노출. 원문 통째 표시 금지.
- 변경 감지는 content_hash. 바뀐 문서를 인용한 공용 FAQ에 "재확인 필요" 표시.

## 평가
- 골든 세트: 리가켐바이오 FAQ 15문항 + 당사 영업이 뽑은 30문항. 정답·필수 출처 포함.
- 릴리스마다 출처 누락률, 정확도, needs_review 비율을 기록(`docs/TEST.md`).

## Related Docs
- [ref/prompts/README.md](ref/prompts/README.md) · [DB.md](DB.md) · [API.md](API.md)
