# QUICK_REF — claude-nav

## 경로
- 프로젝트: `C:\Users\shin.buheon\Desktop\claude-nav`
- 시드 원본(읽기 전용): `C:\Users\shin.buheon\Desktop\10_Claude영업\00_마스터자료`, `...\01_고객사\리가켐바이오`
- 메모리: `C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md`
- 컨텍스트: `.claude/ctx.json`

## 명령
```bash
npm run dev
npx prisma migrate dev
npm run lint && npm test          # 단위 테스트. DB 테스트는 건너뜀
npm run test:db                   # 개발 DB 통합 테스트(승인 게이트·DB 트리거). docker의 claude-nav-db 필요, 만든 행은 직접 지움
```

## 모듈 지도 (src/lib)
| 모듈 | 역할 | 주 사용처 |
|---|---|---|
| `ingest/ingest.ts` | 파일 등록·파싱, AI 분해, 76문항 직접 들여오기 (Bronze → Silver) | 자산 화면 |
| `review/gates.ts` | 승인 게이트 순수 함수: 마스킹 확인·시효 필수·질문 복원·일괄 승인 대상 | 승인, 단위 테스트 |
| `review/approval.ts` | 승인·반려·병합·일괄 승인 (Silver → Gold), 비슷한 Q&A 조회 | 검수 큐 |
| `inquiry/resolve.ts` | 미해결 질문 해소 3종, 사람 판정 | 미해결 질문, 문의 테스트 |
| `ask/*` | F1 문의창구: 정규화, 검색, 생성, 인용 검증, 공식 근거 연결 | 문의 테스트 |
| `masking.ts` · `validity.ts` | 마스킹 후보·시효 후보 탐지 | 들여오기, 승인 게이트 |
| `ai/*` | Anthropic 호출, 일일 비용 장부, 분해, 오류 번역 | 분해, 문의 |

승인 규칙을 바꿀 때는 `review/gates.ts`와 `tests/gates.test.ts`를 함께 고친다. DB 수준 규칙(사람만 게시)은 `prisma/sql/rls.sql`의 `guard_publish()`다.

## 규칙 한 줄씩
- 출처 없는 답변 금지
- 모든 쿼리에 tenant_id
- 시효 정보는 valid_from
- 원본 자산 수정 금지
- 고객 데이터 커밋 금지(.gitignore)

## 결정 찾기
- 왜 이렇게 했나 → `docs/PRD.md`
- 다음에 뭐 하나 → `PROGRESS.md`, `docs/ROADMAP.md`
