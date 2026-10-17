# claude-nav — 문서 목차
> 새 문서 추가 시 여기에 먼저 등록할 것.

## 핵심 문서
| 문서 | 설명 |
|------|------|
| [README.md](../README.md) | 프로젝트 개요 |
| [GOALS.md](GOALS.md) | Goal · 목적 · 목표 · 고객 가치 4축 · 수익 3층 · 역산 표. PRD·ROADMAP과 충돌하면 이 문서가 이긴다 |
| [PRD.md](PRD.md) | 기획서. 기능(F1~F10)·사용자·과금·확인 필요 항목 |
| [CLAUDE.md](../CLAUDE.md) | AI 협업 규칙 + 도메인 규칙 |
| [PROGRESS.md](../PROGRESS.md) | 태스크 추적 |
| [QUICK_REF.md](QUICK_REF.md) | 자주 쓰는 명령·경로 한 장 |

## 개발 문서
| 문서 | 설명 |
|------|------|
| [ROADMAP.md](ROADMAP.md) | v0 PoC → v1 MVP → v2 확장 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 멀티테넌트 구조, 파일·알림·백그라운드 작업 |
| [DB.md](DB.md) | 스키마 개요, RLS, 마이그레이션 규칙 |
| [AUTH.md](AUTH.md) | 역할 3종, Cognito, SSO 확장 |
| [AI_SYSTEMS.md](AI_SYSTEMS.md) | 문의창구 RAG, 자산화 파이프라인, 출처 규칙 |
| [API.md](API.md) | 외부 연동: Anthropic 문서 수집, Compliance API, Bedrock |
| [BILLING.md](BILLING.md) | 구독 모델, 청구서 기반 과금 |
| [DESIGN.md](DESIGN.md) | 브랜드, 컴포넌트, 대시보드 시각화 |
| [DEPLOY.md](DEPLOY.md) | AWS 배포 (리전은 계약 시 지정) |
| [TEST.md](TEST.md) | 테스트 전략 |

## 점검·제안
| 문서 | 설명 |
|------|------|
| [DESIGN_REVIEW_2026-10-17.md](DESIGN_REVIEW_2026-10-17.md) | 설계 공백 점검: 보강 후보 12건, 빌려 쓸 형식, 인접 솔루션, 위험. **제안이며 결정 아님** |

## 기획 덱
| 문서 | 설명 |
|------|------|
| [deck/claude-nav_전체흐름_설계안_2026.10.16.pptx](deck/claude-nav_전체흐름_설계안_2026.10.16.pptx) | 전체 흐름 설계안 14장 (내부 기획용). PDF 동봉 |
| [deck/make_design_deck.js](deck/make_design_deck.js) | 덱 빌드 스크립트. 수정은 여기서, PDF는 출력 전용 |

## 콘텐츠 문서
| 문서 | 설명 |
|------|------|
| [CONTENT_INVENTORY.md](CONTENT_INVENTORY.md) | 자산화할 시드 콘텐츠 24건과 앱 내 매핑 |
| [ref/README.md](ref/README.md) | 외부 참조 자료 목록 |
| [ref/prompts/README.md](ref/prompts/README.md) | 앱 내부 AI 프롬프트 모음 |
