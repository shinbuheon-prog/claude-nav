# prompts — 앱 내부 AI 프롬프트

각 프롬프트는 파일 하나. 파일명 = 용도. 변경은 버전 접미사 없이 git 이력으로 추적한다.

| 파일(예정) | 용도 | 모델 등급 |
|---|---|---|
| answer_with_citations.md | F1 답변 생성. 문장마다 [n] 인용, 근거 없으면 "확인이 필요합니다" | Sonnet급 |
| page_to_qa.md | F6 페이지 → Q&A 1~3개 분해, 페이지 번호 보존 | Haiku급 |
| mask_candidates.md | 고객사명·담당자명·금액 마스킹 후보 표시 | Haiku급 |
| validity_detect.md | 단가·한도·모델명 포함 여부 → needs_validity_tag | Haiku급 |
| summarize_official_doc.md | 공식 문서 요약(원문 복제 금지, 링크 필수) | Haiku급 |
| usecase_template_fill.md | F4 ② 사례를 "과제→방법→결과→절감" 템플릿으로 정리 | Sonnet급 |

## 공통 규칙
- 시스템 프롬프트에 테넌트 이름을 넣지 않는다(프롬프트 캐시 공유).
- 출력은 JSON 스키마 지정. 파싱 실패는 재시도 1회 후 needs_review.
