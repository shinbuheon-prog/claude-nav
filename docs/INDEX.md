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
| [ARCHITECTURE.md](ARCHITECTURE.md) | 목표 구조(웹·작업자 컨테이너, RLS 격리, 작업 큐), 신뢰 경계, v0→v1 기반 공사 B0~B8 |
| [DB.md](DB.md) | 스키마 개요, RLS, 마이그레이션 규칙 |
| [AUTH.md](AUTH.md) | 역할 3종, Cognito, SSO 확장 |
| [AI_SYSTEMS.md](AI_SYSTEMS.md) | 문의창구 RAG, 자산화 파이프라인, 출처 규칙 |
| [API.md](API.md) | 외부 연동: Anthropic 문서 수집, Compliance API, Bedrock |
| [BILLING.md](BILLING.md) | 구독 모델, 청구서 기반 과금 |
| [DESIGN.md](DESIGN.md) | 브랜드, 컴포넌트, 대시보드 시각화 |
| [DEPLOY.md](DEPLOY.md) | 환경·릴리스 흐름·DB 변경 규칙·롤백·백업 (리전은 계약 시 지정) |
| [SECURITY_REGION.md](SECURITY_REGION.md) | 보안 질의서 리전·데이터 위치 답변 기준(5층), 금지 표현, 구현 갭 |
| [TEST.md](TEST.md) | 테스트 전략과 릴리스 게이트(격리 테스트 포함) |
| [adr/README.md](adr/README.md) | 아키텍처 결정 기록 12건(ADR-001~012) + ADR-013(답변 엔진 추상화·STORM 2트랙) |
| [STORM_DIRECTION.md](STORM_DIRECTION.md) | 사이오닉 STORM 파트너 PoC 이후의 고도화 방향(권장: 답변 엔진 추상화 + 2트랙), 미팅 확인 사항, 결정 Q99~Q107(채택), 작업 목록 S0~S4 (2026-10-23) |
| [RUNBOOK.md](RUNBOOK.md) | 운영 절차 10종 뼈대(장애·롤백·복구·키 유출·격리 의심·비용 폭주·수집 실패·온보딩·오프보딩) |
| [SECURITY.md](SECURITY.md) | 보안 설명서 초안(구현됨/계획 구분). 법무·보안 검토 전, 외부 비공개 |

## 점검·제안
| 문서 | 설명 |
|------|------|
| [DESIGN_REVIEW_2026-10-17.md](DESIGN_REVIEW_2026-10-17.md) | 설계 공백 점검: 보강 후보 12건, 빌려 쓸 형식, 인접 솔루션, 위험. **제안이며 결정 아님** |
| [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) | 유료 배포·운영 사전 점검: 구현 난점 17·운영 위험 13·사업/법무 위험 8, 배포 게이트 12, 결정 Q87~Q107 기록. 열린 항목 DN-1~4 |

## 고객 데모
| 문서 | 설명 |
|------|------|
| [DEMO.md](DEMO.md) | 고객 데모 자료의 결정(DM-80~86)·갱신 절차·비어 있는 것 |
| [demo/SCRIPT.md](demo/SCRIPT.md) | 15분 시연 스크립트와 예상 질문 |
| [demo/status.json](demo/status.json) | 구현 상태 단일 원천(시연 가능·구축 중·로드맵). 덱이 이 값으로 만들어진다 |
| [demo/Claude_도입네비게이터_소개_2026.10.17.pptx](demo/Claude_도입네비게이터_소개_2026.10.17.pptx) | 고객 소개 덱 10장 (PDF 동봉). 빌드: `demo/make_customer_deck.js` |

## 기획 덱
| 문서 | 설명 |
|------|------|
| [deck/claude-nav_전체흐름_설계안_2026.10.25.pptx](deck/claude-nav_전체흐름_설계안_2026.10.25.pptx) | 전체 흐름 설계안 v0.4 27장 (내부 기획용): 포지셔닝·**타겟(AWS Marketplace 구독 고객)·역할·3단계 도입 시나리오·토큰 절약 원칙(03장)**·전체 구조·문의창구 흐름·답변 엔진 2트랙·고객 화면·화면 지도·기능 명세 F1~F10·데이터 모델·기반 공사·기술 구조·운영 흐름·로드맵. PDF 동봉. 빌드 `node docs/deck/make_design_deck_v04.js` (v0.1~v0.3은 같은 폴더) |
| [JP_CASES_SYNTHESIS.md](JP_CASES_SYNTHESIS.md) | 일본 Cortex 사례 4건 종합: 이미 같은 구조인 것 / 없는 것(F11 운영 컨텍스트·F12 내보내기·MCP·채널·근거 뷰) / 유료 버전 설계 결론 / 결정 Q132~Q136 |
| [golden/README.md](golden/README.md) | 골든 세트 하네스(S1-5·ADR-014 ⑤): 가짜 FAQ·공식 문서 픽스처, 질문 20문항, 실행 결과(runs/)·판정 CSV, 검색 재현율. `npm run golden` |
| [golden/EMBEDDING_DECISION_2026-10-25.md](golden/EMBEDDING_DECISION_2026-10-25.md) | 임베딩 도입 판단 자료(Q121): 20문항 재현율 실측, 선택지 A 어휘 사전 / B 임베딩(DN-4) / C 번역, 합격 기준 |
| [deck/make_design_deck.js](deck/make_design_deck.js) | 덱 빌드 스크립트. 수정은 여기서, PDF는 출력 전용 |

## 콘텐츠 문서
| 문서 | 설명 |
|------|------|
| [CONTENT_INVENTORY.md](CONTENT_INVENTORY.md) | 자산화할 시드 콘텐츠 24건과 앱 내 매핑 |
| [ref/README.md](ref/README.md) | 외부 참조 자료 목록 |
| [ref/prompts/README.md](ref/prompts/README.md) | 앱 내부 AI 프롬프트 모음 |
