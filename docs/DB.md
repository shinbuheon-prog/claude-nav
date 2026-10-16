# DB — claude-nav

## Purpose
PostgreSQL 하나에 테넌트 데이터·콘텐츠·벡터를 둔다. RLS로 격리하고 Prisma로 마이그레이션한다.

## Current State
- 스키마 초안. Prisma 파일 미작성.

## Schema Overview
| 테이블 | 핵심 열 | 메모 |
|---|---|---|
| tenants | id, name, plan_tier, seat_count, retention_months, log_optin, status | 고객사 |
| users | id, tenant_id, cognito_sub, email, role(cm_operator/tenant_admin/member), dept | CM 운영자는 tenant_id NULL |
| contents | id, tenant_id(NULL=공용), type(faq/guide/prompt/usecase/skill), title, body_md, source_asset_id, source_content_id, status(draft/review/published/retired), valid_from, superseded_by, tags[] | F2·F4·F5 공통 |
| content_embeddings | content_id, chunk_idx, embedding vector(1024), chunk_text | pgvector |
| assets | id, s3_key, filename, kind(pdf/pptx/docx/csv), uploaded_by, tenant_id, page_count | 원본 파일 |
| asset_pages | asset_id, page_no, text, title | 분해 결과 |
| qa_candidates | id, asset_id, page_no, question, answer, status(pending/accepted/rejected), reviewer_id | F6 검수 큐 |
| official_docs | id, url, title, summary_md, last_fetched, content_hash | Anthropic 공식 문서 요약 |
| official_doc_embeddings | doc_id, chunk_idx, embedding, chunk_text | |
| inquiries | id, tenant_id, user_id, question, answer_md, citations jsonb, status(answered/needs_review/escalated), escalated_to | F1·F5 |
| usage_uploads | id, tenant_id, asset_id, schema_version, period_start, period_end | F3 |
| usage_rows | upload_id, user_email, dept, model, input_tokens, output_tokens, date, raw_json | |
| promotions | id, content_id, from_scope(personal/dept/tenant), to_scope, approved_by, at | 권장안 B |
| audit_events | id, tenant_id, actor_id, action, target_type, target_id, diff jsonb, ip, at | |
| subscriptions | tenant_id, tier, started_at, renew_at, invoice_ref | BILLING |

## RLS 규칙
- 모든 tenant 소유 테이블에 `USING (tenant_id = current_setting('app.tenant_id')::uuid OR tenant_id IS NULL)`.
- 쓰기 정책은 `tenant_id = current_setting(...)`만. 공용 행 쓰기는 `app.role = 'cm_operator'` 세션에서만.
- Prisma 연결 시 트랜잭션 시작마다 `SET LOCAL app.tenant_id`, `app.role`.

## Migration Rules
- Prisma migrate. 마이그레이션 이름은 `YYYYMMDD_설명`.
- 열 삭제는 두 단계(deprecate → 다음 릴리스에 drop).
- RLS 정책은 Prisma가 못 다루므로 `prisma/sql/rls.sql`에 두고 마이그레이션 후 적용.

## Query Patterns
- 벡터 검색: `ORDER BY embedding <=> $1 LIMIT 8`, 공용 + 자기 테넌트 콘텐츠만.
- FAQ 우선: inquiries 생성 전에 contents(type=faq) 전문검색 → 임계값 넘으면 RAG 생략.

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) · [AI_SYSTEMS.md](AI_SYSTEMS.md)
