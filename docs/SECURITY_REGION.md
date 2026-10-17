# SECURITY_REGION — 보안 질의서 리전·데이터 위치 답변 기준

## Purpose
고객 보안 질의서의 "데이터는 어디에 저장·처리되나요"에 일관되게 답하기 위한 기준이다. 위치는 한 가지가 아니라 5층이라, 층을 나누어 답한다. 확인일 2026-10-17 (시효 정보 — 6개월 안에 재확인).
※ 이 문서의 리전명은 AWS·Anthropic 문서의 제공 현황 사실이며 배포 리전의 결정이 아니다. 배포 리전은 계약 시 지정한다.

## Current State
- 문서(AI_SYSTEMS·PRD)는 "Claude via Amazon Bedrock"을 기본으로 적었지만, v0 코드(`src/lib/ai/client.ts`)는 Anthropic API를 직접 호출한다(`ANTHROPIC_API_KEY`). Bedrock 호출은 아직 구현되지 않았다 → DOC_CONFLICT, 4장 참조.
- 배포 전(미배포). 고객 데이터 처리는 시작 전.

## 1. 위치를 묻는 질문은 5층으로 나눈다
| 층 | 무엇 | 어디에 있나 | 누가 정하나 | 근거 |
|---|---|---|---|---|
| ① 앱 데이터 | claude-nav의 DB·S3·작업자 | 배포 리전 | 계약 시 지정. 고객이 리소스마다 선택 | AWS 고객 계약 1.4 |
| ② 앱의 AI 추론 (Bedrock) | 답변 생성·분해·임베딩 | 엔드포인트 종류에 따라 다름: 글로벌은 전 리전 동적 라우팅, 지역은 일본·미국·유럽·호주 추론 프로필 또는 단일 리전(In-region) | 엔드포인트 선택. 지역은 글로벌 대비 +10% | Claude in Amazon Bedrock 문서 |
| ③ 앱의 AI 추론 (Anthropic API 직접) | v0 현재 구현 | 저장: 미국(workspace geo는 us만). 추론: 기본 global, us 지정 가능(1.1배). 일본 고정 불가 | 요청 파라미터 | Claude Platform 데이터 레지던시 문서 |
| ④ Claude Enterprise 서비스 본체 | 고객 임직원이 쓰는 Claude 앱의 대화·파일 | 저장: 미국. 추론: 기본적으로 미국·유럽·아시아·호주 중 일부 국가로 라우팅 | 추론만 「US-only inference」 토글(사용량 기반 Enterprise, 사용료 1.1배). 저장은 선택 불가 | Anthropic 개인정보 센터, support.claude.com 15422948 |
| ⑤ 커넥터·제3자 | Slack·Google Drive 등 | 각 서비스 인프라(미국 밖일 수 있음) | 해당 서비스 | support.claude.com 15422948 |

계정 발급 경로(클래스메소드 경유 AWS Japan 파트너 계약)와 AWS Marketplace 오퍼는 계약·결제 경로이며 위 5층의 위치를 정하지 않는다. Enterprise 본체는 Anthropic이 운영하는 서비스이고, 서비스별 약관 D항이 「호스팅 서비스」로 규정한 것은 Bedrock과 Vertex다.

## 2. 질문별 표준 답변
| 질문 | 답변 (고객 전달 문안) |
|---|---|
| 데이터는 어디에 저장·처리되나요? | 앱 데이터(DB·파일)는 계약 시 지정한 AWS 리전에 저장됩니다. AI 응답 생성의 처리 위치는 선택한 Bedrock 엔드포인트에 따르며, 거주 요건이 있으면 지역 엔드포인트로 고정합니다. Claude Enterprise 서비스 자체의 데이터는 당사 앱과 별개로 Anthropic 정책에 따라 미국에 저장됩니다. ⚠ Bedrock 전환 전(4장 D-1)에는 이 답변을 쓰지 않는다 |
| 일본 안에서만 처리할 수 있나요? | 앱 데이터는 일본 리전에 둘 수 있고, AI 추론은 Bedrock 일본 추론 프로필(도쿄·오사카) 또는 도쿄 단일 리전 엔드포인트로 일본 안에서 처리하도록 구성할 수 있습니다. 목적지 리전은 GetInferenceProfile로 확인합니다. Claude Enterprise 본체에는 일본 저장 옵션이 없습니다 |
| 한국 안에서만 처리할 수 있나요? | 앱 데이터는 한국 리전에 둘 수 있으나, Claude의 추론이 한국 안에서 처리된다고는 보장할 수 없습니다. 2026-10-17 문서 기준 서울 리전은 글로벌 엔드포인트만 제공합니다. Claude Enterprise 본체에도 한국 저장 옵션이 없습니다 |
| AWS 계정·Marketplace로 계약하면 위치가 달라지나요? | 달라지지 않습니다. 계정 발급과 Marketplace는 계약·결제 경로입니다. Claude Enterprise의 저장·처리 위치는 Anthropic 정책이 정합니다 |
| 미국 밖 처리를 막을 수 있나요? | Claude Enterprise는 「US-only inference」(Organization settings > Data and privacy)로 추론을 미국 서버에 고정할 수 있습니다. 사용료가 1.1배이고 저장 위치와 커넥터 처리 위치는 바뀌지 않습니다 |
| 입력 데이터로 모델을 학습하나요? | 상용 약관상 Anthropic은 고객 콘텐츠로 모델을 학습할 수 없습니다. 다만 고객이 Development Partner Program을 직접 켜면 예외입니다(서비스별 약관 E) |
| 라우팅이 실제로 지켜지는지 확인할 수 있나요? | Claude API·Console 조직은 Usage and Cost API에서 inference_geo(global·us·not_available)로 묶어 확인합니다. Bedrock은 GetInferenceProfile의 목적지 리전과 CloudTrail로 확인합니다. Enterprise Analytics API의 같은 필드 제공 여부는 문서 미확인 |

## 3. 쓰지 않는 표현
- "모든 데이터가 지정 리전 안에 머문다" — Bedrock 글로벌 라우팅·Anthropic 저장(미국)과 충돌한다
- "AWS Japan 계약이므로 일본 리전" — 계약 주체와 리전은 별개다
- "한국 리전에서만 처리" — 서울 리전은 글로벌 엔드포인트만 있다
- "Marketplace로 사면 데이터가 AWS 안에 있다" — Enterprise 본체는 Anthropic 운영이다
- 특정 리전명을 배포 전제로 적는 표현(기존 규칙, 2026-10-16)

## 4. 현재 구현과의 갭과 결정 (2026-10-17 ADR-003 반영)
| ID | 쟁점 | 내용 | 결정 / 상태 |
|---|---|---|---|
| DOC_CONFLICT | 문서 ↔ 코드 | AI_SYSTEMS·PRD는 Bedrock 기본, 코드는 Anthropic API 직접. 코드대로면 고객 자산이 프롬프트에 들어갈 때 저장 위치는 미국, 추론은 글로벌이 기본이다 | **결정(B4 구현 반영: 인터페이스·한도는 완료, Bedrock 어댑터는 미검증)**: AI 호출을 제공자 인터페이스 뒤로 옮기고(B4) v1 고객 경로는 Bedrock 지역 엔드포인트. Anthropic 직접 호출은 내부 v0·평가 전용. **구현 전까지는 코드가 여전히 직접 호출이므로 고객 데이터를 받지 않는다** |
| D-1 | Bedrock 전환 시점 | 거주 요건이 있는 고객에게 Bedrock 전환 전 서비스를 제공할지. 제공 전에 2장 첫 답변을 쓸 수 없다 | **결정**: 전환 전에는 거주 요건 고객을 받지 않는다 |
| D-2 | 폴백 Anthropic API | PRD가 정한 폴백이 켜지면 위치가 미국·글로벌로 바뀐다. 거주 요건 고객의 폴백 허용 여부 | **결정**: 고객 경로에 폴백 없음. 장애·상한 시 FAQ 직반환과 "확인 필요"로 동작 |
| D-3 | 배포 리전 | 거주 요건 충족이 필요하면 지역 엔드포인트를 제공하는 리전을 골라야 한다(서울은 글로벌만) | 계약 시 지정(DN-3). 거주 요건 고객은 전용 스택 옵션(ADR-001) 검토 |
| D-4 | 모델 확장 | Bedrock 일본 추론 프로필의 제공 모델은 모델마다 다르다. 쓰는 모델별로 확인한다 | 미결: Bedrock 접근 권한(DN-4) 확보 후 모델별 확인 |

## 5. 확인 방법
- Bedrock 추론 범위: `GetInferenceProfile`로 목적지 리전 확인. 접두사(`jp.` 등)만 믿지 않는다(AWS 문서 권고).
- 호출 기록: CloudTrail, 프롬프트·응답은 Bedrock 호출 로깅을 별도 설정.
- API 직접 사용 시: Usage and Cost API `group_by[]=inference_geo`.

## 6. 출처 (확인일 2026-10-17)
| 문서 | 확인한 내용 |
|---|---|
| privacy.claude.com/en/articles/7996890 (2026-06-15) | 상용 제품 라우팅 기본, 저장은 미국 |
| support.claude.com/en/articles/15422948 | US-only inference: 범위·1.1배·저장 비포함 |
| platform.claude.com/docs/en/manage-claude/data-residency | inference_geo(global·us), workspace geo(us만), 1.1배 |
| platform.claude.com/docs/en/manage-claude/usage-cost-api | inference_geo로 그룹·필터 |
| platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock | 엔드포인트 종류, 지역 +10%, 리전별 제공(도쿄 JP·In-region, 오사카 JP, 서울 글로벌만) |
| docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html | 목적지 리전 확인 방법 |
| aws.amazon.com/agreement | 1.4 고객이 저장 리전을 지정 |
| anthropic.com/legal/service-specific-terms (2026-08-31) | D 마켓플레이스·호스팅 서비스, E Development Partner Program |
| anthropic.com/legal/commercial-terms (2025-06-17) | B 학습 금지 |
| 10_Claude영업/01_고객사/(고객사) 보안검토자료 (2026-07-08) | 일본 본사 회신: Enterprise UI 레지던시 옵션 없음, 일본 고정 불가 → 본 문서와 일치 |

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) · [DEPLOY.md](DEPLOY.md) · [AI_SYSTEMS.md](AI_SYSTEMS.md) · [API.md](API.md) · [PRD.md](PRD.md)
