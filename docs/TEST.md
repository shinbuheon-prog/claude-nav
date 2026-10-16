# TEST — claude-nav

## Purpose
테넌트 격리와 출처 규칙은 깨지면 사업이 끝나는 항목이므로 자동 테스트로 지킨다.

## Current State
- 테스트 없음.

## 층별 전략
| 층 | 도구 | 반드시 덮는 것 |
|---|---|---|
| 단위 | Vitest | CSV 파서(스키마 버전별), 인용 번호 검증기, 마스킹 후보 탐지 |
| 통합 | Vitest + 테스트 Postgres | RLS: 테넌트 A 세션이 B 행을 못 읽음, 공용 행 쓰기는 cm만 |
| E2E | Playwright | 초대→로그인→질문→출처 표시, CSV 업로드→대시보드 |
| AI 평가 | 스크립트 | 골든 세트 45문항: 출처 누락률 0%, 정확도 ≥90% |

## 릴리스 게이트
- CI 전부 통과 + AI 평가 리포트 첨부 + RLS 통합 테스트 녹색.

## Related Docs
- [AI_SYSTEMS.md](AI_SYSTEMS.md) · [DB.md](DB.md)
