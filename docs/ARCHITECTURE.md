# ARCHITECTURE — claude-nav

## Purpose
멀티테넌트 SaaS를 1인이 운영할 수 있는 최소 구성으로 설계한다. 모든 고객사 데이터는 지정한 AWS 리전 안에 머문다. 고객사 계정은 클래스메소드(AWS Japan 파트너 계약)를 통해 발급되므로 리전은 계약 시 명시하고, 특정 리전명을 전제로 적지 않는다.

## Current State
- 설계 초안. 구현 전.

## 구성도 (텍스트)
```
[브라우저] ─ HTTPS ─> [Amplify Hosting: Next.js 16 SSR]
                          │  Server Actions / Route Handlers
                          ├─> [Cognito]  로그인·역할 클레임
                          ├─> [RDS Postgres + pgvector]  테넌트 데이터·벡터
                          ├─> [S3]  업로드 원본(PDF·CSV), 분해 결과
                          ├─> [Bedrock: Claude / 임베딩]  답변·분해·요약
                          ├─> [SES]  알림 메일
                          └─> [SQS + Lambda]  무거운 작업(PDF 분해·임베딩·CSV 파싱)
외부: Anthropic 공식 문서 크롤·요약(일 1회), (v2) Compliance API
```

## 멀티테넌트 원칙
- 단일 DB, 모든 테이블에 `tenant_id`. Postgres RLS 정책으로 세션 변수 `app.tenant_id`와 일치하는 행만 허용.
- 공용 콘텐츠(당사 검수 자산·FAQ·교육 카드)는 `tenant_id IS NULL`. 읽기는 전 테넌트, 쓰기는 CM 운영자만.
- 고객사가 공용 콘텐츠를 복제하면 `source_content_id`를 남겨 공용 원본이 갱신될 때 "새 판 있음"을 표시한다.

## 파일 처리
- 업로드는 S3 presigned URL로 직접. 메타데이터만 DB.
- PDF·PPTX·DOCX 분해는 Lambda(Python: pymupdf, python-pptx, python-docx). 결과는 페이지 단위 JSON으로 S3와 DB에 저장.
- CSV는 스키마 버전 감지 후 파싱. 알 수 없는 열은 버리지 않고 `raw_json`에 보존.

## 백그라운드 작업
- SQS 큐 하나, 작업 종류별 메시지 타입. 실패는 DLQ. 재시도 3회.
- 공식 문서 수집 배치: EventBridge 일 1회. 변경된 페이지만 재요약·재임베딩.

## 알림
- SES 이메일. 템플릿 4종: 신규 공용 콘텐츠, 사용량 급변, 미사용 시트, 미해결 질문 적체.
- 테넌트별 수신 설정. 기본은 관리자만.

## 감사 로그 (앱 자체)
- 테이블 `audit_events`: actor, tenant, action, target, before/after 요약, IP, at. 90일 뒤 S3로 아카이브.

## 보안·보존
- 시크릿은 Secrets Manager. 앱 코드·문서에 값 금지.
- 테넌트별 `retention_months`(기본 13). 만료 데이터는 주 1회 배치로 삭제하고 감사 로그에 남긴다.
- 대화 로그(v2)는 opt-in 플래그가 켜진 테넌트만 수집.

## Related Docs
- [DB.md](DB.md) · [AUTH.md](AUTH.md) · [AI_SYSTEMS.md](AI_SYSTEMS.md) · [DEPLOY.md](DEPLOY.md)
