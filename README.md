# claude-nav — Claude 도입 네비게이터
> Claude Enterprise를 도입한 고객사가 계약 날인 이후 스스로 정착·확대할 수 있도록 돕는 웹앱. 클래스메소드코리아가 온보딩 시 접근 권한을 부여하는 유료 부가 서비스.

## 무엇을 하는가
| 기능 | 한 줄 |
|---|---|
| 문의창구 | Anthropic 공식 문서 + 당사 검수 자산 기반으로 답하고, 출처 링크를 반드시 남긴다 |
| 교육 콘텐츠 | 프롬프트 예시 · 부서별 유즈케이스 · Skill·Cowork·Claude Code 입문 |
| 사용량 대시보드 | Claude Enterprise Analytics API 연동(또는 콘솔 CSV 업로드)으로 시트·토큰·부서별 활용도·Skill 채택률을 보드로 |
| 팀 지식 자산화 | 프롬프트·프로젝트·Skill 라이브러리, 유즈케이스 사례집, (v2) 대화 로그 분석 |
| 운영 FAQ | 고객사 담당자가 매번 받던 사내 질문을 FAQ 검색으로 흡수 |
| 자산화 파이프라인 | 당사 답변서 PDF → Q&A 분해 → 검수 → 공용 FAQ 승격 |

## 빠른 시작
```bash
# 의존성 설치 후 개발 서버
npm ci   # Next.js 16 · React 19 · Tailwind 4 (2026-10-16 스캐폴딩)
npm run dev
```

## 문서
| 문서 | 설명 |
|------|------|
| [docs/PRD.md](docs/PRD.md) | 기획서 — 결정의 단일 출처 |
| [CLAUDE.md](CLAUDE.md) | AI 협업 규칙 |
| [docs/INDEX.md](docs/INDEX.md) | 전체 문서 목차 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | v0 → v1 → v2 로드맵 |
| [docs/CONTENT_INVENTORY.md](docs/CONTENT_INVENTORY.md) | 자산화할 시드 콘텐츠 목록 |

## 라이선스
Proprietary — Classmethod Korea
