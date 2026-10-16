# claude-nav (Claude 도입 네비게이터) — Claude Code Rules

## Project Context
- 제품: Claude Enterprise 도입지원 웹앱. 클래스메소드코리아가 고객사에 유료로 배포하는 멀티테넌트 SaaS
- 스택: TypeScript · Next.js 15 (App Router) · PostgreSQL + pgvector · Prisma | 팀 규모: 혼자 | 배포: AWS 서울 리전
- 작업 언어: 한국어로 응답할 것. 코드 식별자·커밋 메시지는 영어
- 컨텍스트 스냅샷: `.claude/ctx.json` (변수 희석 시 재읽을 것)
- 기획 결정의 단일 출처: `docs/PRD.md`. 기능을 추가·변경하기 전에 PRD의 "확인 필요" 표를 먼저 본다

## Response Guidelines
- 대용량 코드는 섹션별 분할 출력, 계속 여부 확인 후 진행
- 멀티스텝 작업은 단계별로 나누고 각 단계 완료 후 파일 저장
- 장기 작업 시 PROGRESS.md 실시간 업데이트

## Harness Rules
- 파일 삭제/이동 전 반드시 사용자 허가 요청
- 외부 서비스 호출 전 의도 명시
- Git 커밋은 사용자 명시 요청 시에만
- `.env*`는 읽지 않는다. 시크릿은 코드·문서·로그에 적지 않는다

## Domain Rules (이 제품 고유)
- **출처 없는 답변 금지**: 문의창구 AI 응답은 Anthropic 공식 문서 URL 또는 당사 검수 자산 ID를 반드시 인용한다. 인용할 수 없으면 "확인 필요"로 답하고 에스컬레이션한다
- **테넌트 격리**: 모든 DB 쿼리는 `tenant_id` 조건을 거친다. 공용 콘텐츠는 `tenant_id IS NULL`로만 공유한다
- **시효 정보 태깅**: 단가·한도·모델명이 들어간 콘텐츠는 `valid_from`/`superseded_by`를 둔다. `10_Claude영업`의 `_정정필요` 사태를 앱에서 재현하지 않는다
- **원본 자산은 읽기 전용**: `C:\Users\shin.buheon\Desktop\10_Claude영업\`의 답변서·덱은 앱이 사본으로 들여오되 원본을 수정·이동하지 않는다
- **고객 데이터 최소 수집**: 사용량 CSV·대화 로그는 고객사 opt-in 후에만, 보존 기간을 명시해 저장한다

## Persistence 역할 분리
- PROGRESS.md: 태스크·단계 추적 (git 추적)
- MEMORY.md: 컨텍스트·결정 보존 (gitignore)
- 혼용 금지

## Memory System
- 경로: C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md

### 세션 시작 루틴
1. ctx.json + MEMORY.md 로드
2. C:\Users\shin.buheon\.claude\projects\pending\pending.md 미처리 항목 확인 → 사용자 알림
3. PROGRESS.md 로드 → 중단 지점 한 줄 요약

### 세션 종료 루틴 ("끝"·"완료"·"고마워" 발화 시)
1. 미저장 산출물 확인 → Notion 저장 제안
2. PROGRESS.md 업데이트
3. 중요 결정 → MEMORY.md 저장 제안

## Notion 저장 규칙
- DB: Notes & Drafts (ID: eba651f1309c4a7ab3403f1bb492c1e6)
- 네이밍: [YYYY-MM-DD] claude-nav [유형] [제목]
- 실패 시 C:\Users\shin.buheon\.claude\projects\pending\pending.md 기록
