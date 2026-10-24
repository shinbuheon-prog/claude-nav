# DESIGN — claude-nav

## Purpose
클래스메소드코리아 브랜드로 10개 이상 화면을 일관되게 만든다. 대시보드 차트가 핵심 화면이다.

## Current State
- 브랜드 에셋: 로고 2종만 확보 (`10_Claude영업/02_템플릿·스킬에셋/브랜드/cmkr_logo_trimmed.png`, `logo_white.png`). 컬러·폰트는 확인 필요(PRD §9-3).
- 디자인 파일 없음. 처음부터 만든다.

## Color & Typography (잠정)
- 컬러 토큰은 `:root` CSS 변수로. 라이트·다크 둘 다.
- 기본 폰트: Pretendard(한글) + 시스템 산세리프. 코드·숫자는 JetBrains Mono.
- 브랜드 컬러 확정 전까지는 중립 회색 + 포인트 1색.

## Component Inventory
| 컴포넌트 | 쓰는 화면 |
|---|---|
| AppShell(사이드바·역할 전환) | 전부 |
| ContentCard(제목·태그·출처·시효 배지) | 교육·라이브러리·사례집·FAQ |
| CitationChip(번호·출처 링크) | 문의창구 |
| ReviewQueueRow(승인·반려·수정) | 자산화 검수·승격 승인 |
| UploadDropzone | CSV·PDF |
| StatTile · TrendChart · BreakdownBar | 대시보드 |
| TenantSwitcher | CM 운영자 |
| AskScreen(질문 폼·바로 시작 칩·답변 카드·기준 3단계) | 고객 문의창구 `/app` (S3, 2026-10-23) |
| AdminInbox · TenantFaqForm | 고객 관리자 `/app/admin` |
| Tile · Line · Bar (`components/usage-widgets`) | 운영자 /usage · 고객 /app/admin 공용 |

사이오닉 PoC 화면(2026-10)에서 가져온 패턴(Q100, S0-4): ① 답변이 만들어지는 기준을 3단계로 옆에 상시 표시 ② 확정 FAQ 제목을 "바로 시작" 칩으로 ③ 상단 지표 3개(확정 FAQ 건수·확인 대기·AI 작업/상한). 가져오지 않은 것: 사이드바 전체 구성·브랜드 색(당사 것 미정).

## 대시보드 시각화 규칙
- 차트 라이브러리: Recharts. `dataviz` 스킬 팔레트 규칙 준수.
- 지표 6개: 시트 사용률, 미사용 시트, 부서별 토큰, 모델 비중, 월별 추이, 한도 소진율.
- 모든 차트에 데이터 기준일과 CSV 업로드 일자 표기.

## Animation Rules
- 페이지 전환 없음. 로딩은 스켈레톤. 승인·반려 피드백은 200ms 토스트.

## Related Docs
- [PRD.md](PRD.md) §6
