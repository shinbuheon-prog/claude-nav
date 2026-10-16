# API — claude-nav

## Purpose
앱이 호출하는 외부 서비스와, 앱이 노출하는 내부 엔드포인트를 정리한다.

## Current State
- 설계 초안. 연동 가능 범위 확인 전(PRD §9-1).

## 외부 연동
| 대상 | 용도 | 버전 | 인증 | 메모 |
|---|---|---|---|---|
| Amazon Bedrock | 답변 생성·분해·임베딩 | v0 | IAM 역할 | 앱과 같은 리전. Claude 모델 제공 리전인지 확인 |
| Anthropic 공식 문서(HTTP) | 일 1회 수집·요약 | v0 | 없음 | robots 준수, 허용 도메인만 |
| Anthropic API | Bedrock 장애 시 폴백 | v1 | API 키(Secrets Manager) | 역외 전송이라 테넌트 설정으로 끄기 가능 |
| Claude Enterprise Analytics API | 사용자별 활동·DAU/WAU/MAU·좌석·프로젝트/Skill/커넥터·토큰·비용 | v1 | 고객사 Primary owner가 발급한 Analytics API 키(`read:analytics`)를 테넌트별 Secrets Manager에 등록. `x-api-key` + `anthropic-version` 헤더 | `https://api.anthropic.com/v1/organizations/analytics/`. 2026-01-01 이후, 활동 1일 지연, 비용 월 마감+7일까지 수정, 조직당 60 rpm. 페이지네이션 커서는 쿼리 고정. 금액은 센트 단위 소수 문자열. 공식: platform.claude.com/docs/en/manage-claude/analytics-api (2026-10-16 확인) |
| Claude Compliance API | 감사 로그·개별 행동·대화 내용 | v2 | 별도 키 종류, 테넌트 opt-in | F4 ③ 전용. 사용량 집계는 Analytics API가 맡는다 |
| Amazon SES | 알림 메일 | v1 | IAM | |
| Amazon Cognito | 인증 | v1 | | AUTH.md |

## 내부 엔드포인트 (Route Handlers)
| 경로 | 메서드 | 역할 | 설명 |
|---|---|---|---|
| /api/inquiries | POST | member+ | 질문 → 답변+출처 |
| /api/inquiries/:id/escalate | POST | tenant_admin | CM 큐로 전달 |
| /api/uploads/presign | POST | tenant_admin, cm | S3 업로드 URL |
| /api/usage/parse | POST | tenant_admin | CSV 파싱 트리거 |
| /api/contents | GET/POST | 역할별 | 콘텐츠 CRUD |
| /api/contents/:id/promote | POST | tenant_admin | 승격 |
| /api/admin/qa-candidates | GET/PATCH | cm | 검수 큐 |
| /api/admin/tenants | GET/POST | cm | 테넌트 관리 |

## Rate Limits
- 문의창구: 사용자당 분 10회, 테넌트당 일 2,000회(구간별 조정).
- 외부 호출 실패는 지수 백오프 3회.

## Related Docs
- [AI_SYSTEMS.md](AI_SYSTEMS.md) · [ARCHITECTURE.md](ARCHITECTURE.md)
