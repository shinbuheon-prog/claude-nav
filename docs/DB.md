# DB — claude-nav

## Purpose
PostgreSQL 하나에 테넌트 데이터·콘텐츠·벡터를 둔다. RLS로 격리하고 Prisma로 마이그레이션한다. 격리 방식은 [ADR-005](adr/005-테넌트-컨텍스트-강제-withTenant와-RLS.md), 배포·변경 규칙은 [DEPLOY.md](DEPLOY.md).

## Current State (2026-10-17, 실측)
- Prisma 스키마 33개 모델, 마이그레이션 10개(`init_v0` · `f1_inquiries_official` · `candidate_meta` · `a_bundle` · `f3_analytics` · `b1_tenancy` · `b3_jobs` · `b4_ai_metering` · `b5_mask_entities` · **`b6_alerts_offboarding`**). 로컬 Docker `claude-nav-db`(포트 15432).
- **B1 완료(2026-10-18)**: B1 시점 26개(B3 이후 27개) 테이블 **모두**에 RLS(FORCE)와 정책 4개(조회·삽입·수정·삭제)가 있고, 정책·판정 함수·`guard_publish` 트리거가 마이그레이션 `b1_tenancy`에 들어 있다(`prisma/sql/rls.sql`은 대체됨). 앱은 RLS를 우회할 수 없는 역할 `claude_nav_app`(`prisma/sql/roles.sql`)으로 연결하고, 마이그레이션은 `npm run db:migrate`(`MIGRATION_DATABASE_URL`, 테이블 소유자)로만 실행한다. 연결 문자열에 `app.role`을 넣지 않는다.
- 모든 DB 접근은 `src/lib/tenancy`의 `db`·`runAs`를 거친다(컨텍스트 없으면 오류). 원시 Prisma 클라이언트 import는 ESLint가 막는다. 자동 교차 테넌트 테스트 17개가 모든 테이블의 분류·정책과 읽기·쓰기·교차 삭제를 검증한다(`tests/tenancy.db.test.ts`).
- `published` 전환은 DB 트리거 `guard_publish()`가 사람 역할만 허용(P2).
- **B3 완료(2026-10-18)**: `jobs` 테이블(분류 B, 27번째 테이블, 정책 4개)과 부분 유일 인덱스 `jobs_active_key_uniq`가 마이그레이션 `b3_jobs`에 있다. 부분 인덱스는 Prisma 스키마로 표현되지 않아 `db:migrate -- diff`에 나타나지 않는다(정상).
- **B4 완료(2026-10-18)**: `ai_usage_daily`(분류 B)·`model_prices`(분류 C, 첫 행에 Sonnet 실측·Haiku 추정 단가)·`tenant_entitlements`(분류 D, 지금은 AI 월 상한 키 하나)가 마이그레이션 `b4_ai_metering`에 있다(이제 총 30개 테이블, 정책 120개). `ai_usage_daily`의 유일 키는 `COALESCE(tenant_id)` 표현식 인덱스라 Prisma 스키마에 나타나지 않는다(정상).
- **B5 완료(2026-10-18)**: `mask_entities`(분류 C, 31번째 아님 — 총 31개 테이블, 정책 124개)가 마이그레이션 `b5_mask_entities`에 있다. 활성 이름의 대소문자 무시 유일 인덱스는 부분·표현식 인덱스라 Prisma 스키마에 나타나지 않는다(정상). `assets.s3_key`는 이제 객체 저장소 키다(과거 행에는 로컬 경로가 남아 있을 수 있으나 읽지 않는다).
- **B6 완료(2026-10-18)**: `alerts`(분류 E, 알림 발신함 — 테넌트 FK 없이 참조만)와 `data_exports`(분류 B, 오프보딩 요청·증빙 — 테넌트 FK는 `SET NULL`이라 테넌트가 삭제돼도 증빙 행이 남음)가 마이그레이션 `b6_alerts_offboarding`에 있고, 총 33개 테이블·정책 132개다. 트리거 `guard_delete_approval`이 삭제 요청의 `approved` 전환을 운영자 역할로만 허용한다(P2).
- **S1 완료(2026-10-24)**: 마이그레이션 `s1_answer_engine` — `tenant_entitlements.value_text`(문자열 값, `answer.engine` = own | storm; `value_int`는 NULL 허용)와 `inquiries.engine`(답한 엔진, 기본 own). 분류는 그대로(D·B), expand만이라 파괴적 변경 없음. 총 33개 테이블·132 정책 변동 없음.
- **ADR-014 ② 완료(2026-10-25)**: 마이그레이션 `c2_official_doc_chunks` — `official_doc_chunks`(분류 C: 읽기 모두·쓰기 운영자/시스템; doc_id+chunk_idx 유일, `tsv` 생성 열 GIN, text·heading_path trigram GIN — 생성 열·GIN은 Prisma 스키마에 표현되지 않음, 정상)와 `official_docs.indexed_hash·indexed_at·chunk_count`. 총 34개 테이블·136 정책.
- **F11 완료(2026-10-25, ADR-015)**: 마이그레이션 `f11_tenant_context` — `tenant_context_records`(분류 B: 자기 테넌트만, `app_row_visible(tenant_id, false)`; kind ∈ decision·glossary·member·rule, status ∈ active·superseded·retired CHECK; synonyms[]·english[]·source_refs JSONB·effective_from·supersedes; (tenant_id, kind, status) 인덱스). expand만. 총 35개 테이블·140 정책(실측).

## Schema Overview (현재)
| 영역 | 테이블 | 메모 |
|---|---|---|
| 테넌트·사용자 | `tenants`(plan_tier, claude_plan, retention_months, status), `users`, `subscriptions` | 사용자는 v0에서 미사용 |
| 콘텐츠 | `contents`(type, status, valid_from, verified_at, article_type, audience, applies_to, official_refs, superseded_by), `content_embeddings`(미사용) | 공용 = `tenant_id IS NULL` |
| 자산화 | `assets`, `asset_pages`, `qa_candidates`(meta·메타 제안값) | Bronze → Silver |
| 공식 문서 | `official_docs`(watch, fail_count, effective_on), `official_doc_snapshots`, `official_doc_changes`, `content_reconfirm`, `official_doc_candidates`, `official_doc_embeddings`(미사용) | 감시·재확인 |
| 문의 | `inquiries`(citations, stage, verdict, resolution, cost_usd) | 질문 원문에 개인정보가 들어올 수 있음 |
| 지표 | `insight_snapshots` | 일별 분자·분모 |
| 사용량(F3) | `analytics_keys`(last4·status, 비밀 본문 없음), `analytics_raw`, `analytics_daily_summary`, `analytics_user_spend`(이메일·이름 → 보존 후 소거), `analytics_adoption`, `analytics_group_names`, `usage_uploads`, `usage_rows`, `promotions` | `usage_rows`는 `tenant_id` 열이 없다(업로드 조인) |
| 감사 | `audit_events` | 승인·키 등록·수집·재확인 해소 등 |

## 목표 (v1)
### 새로 만들 테이블
| 테이블 | 역할 | 결정 |
|---|---|---|

### RLS 분류 (모든 테이블이 아래 넷 중 하나에 속해야 한다)
| 분류 | 정책 | 해당 테이블 |
|---|---|---|
| **A. 테넌트 소유(+공용 행)** | 읽기: `tenant_id = app_tenant_id() OR tenant_id IS NULL`. 쓰기: 자기 테넌트만, 공용 행은 운영자만 | `contents`, `assets`, `qa_candidates`(+`tenant_id` 추가), `content_reconfirm`(+`tenant_id`), `insight_snapshots`(+`tenant_id`) |
| **B. 테넌트 전용** | `tenant_id = app_tenant_id()`. 운영자는 서버가 검증한 역할로 전체 | `inquiries`, `users`, `subscriptions`, `promotions`, `audit_events`, `jobs`(NULL = 전역 작업), `usage_uploads`, `usage_rows`(+`tenant_id`), `analytics_*`, `jobs`, `ai_usage_daily`, `tenant_entitlements`, `data_exports` |
| **C. 전역 참조(읽기 전체, 쓰기 운영자)** | 읽기 모두, 쓰기 운영자 | `official_docs`·`official_doc_*`(스냅샷·변경·후보·임베딩), `model_prices`, `mask_entities` |
| **D. 테넌트 메타** | 자기 행만 읽기, 쓰기 운영자 | `tenants`, `analytics_keys` |

규칙: 새 테이블은 분류를 명시하고 `tenant_id`와 정책을 **같은 마이그레이션**에 넣는다. 자동 교차 테넌트 테스트가 정보 스키마에서 테이블 목록을 읽어, 분류에 없는 테이블이나 정책이 없는 테이블이 생기면 실패한다.

### 세션 규약
- 앱은 `withTenant(ctx, fn)`으로만 DB에 접근한다: 트랜잭션 시작 → `SET LOCAL app.tenant_id`, `app.role` → `fn`. 직접 `prisma.*` 호출은 린트로 금지.
- 앱 DB 역할은 `NOSUPERUSER NOBYPASSRLS`, 테이블 소유자가 아님(`FORCE ROW LEVEL SECURITY`). 마이그레이션은 별도 역할.
- 커넥션 풀을 쓸 때 세션 단위 설정에 기대지 않는다(트랜잭션 단위 `SET LOCAL`만).

## Migration Rules
- Prisma migrate. 이름은 `YYYYMMDDHHMMSS_설명`.
- **expand → 배포 → contract**: 열 삭제·이름 변경은 두 릴리스에 나눈다.
- 확장(`vector`·`pg_trgm`)은 프로비저닝 때 만들고 마이그레이션에서 만들지 않는다.
- 정책·트리거(`guard_publish` 포함)는 마이그레이션 파일에 포함한다.
- 배포 앞 단계에서 별도로 실행하고, 실패하면 배포를 멈춘다. 롤백은 하지 않는다(전진만).

## Retention (ADR-011)
| 데이터 | 보존 | 구현 |
|---|---|---|
| 사용자별 비용의 이메일·이름 | 13개월 | **구현됨**(`purgeExpiredPersonalData`) |
| 문의 질문·답 | 13개월(테넌트 `retention_months`) | **구현됨**(`retention.purge`, B6) |
| 감사 로그 | 3년(36개월) | **구현됨**(`retention.purge`) |
| 업로드 원본 | 계약 종료 후 30일 | **구현됨**(오프보딩: 통보 + 30일 유예 뒤 사람 승인 삭제) |
| 끝난 작업 기록·보낸 알림 | 90일·12개월 | **구현됨**(`retention.purge`) |
| 백업 | 35일 | RDS 설정 |

## Query Patterns
- 현재 후보 검색: `word_similarity`(제목) + 토큰 `ILIKE` 가중합. 규모가 커지면 trigram GIN 색인을 점검한다.
- 벡터 검색(`ORDER BY embedding <=> $1`)은 **골든 세트로 어휘 검색 재현율을 측정한 뒤** 도입 여부를 정한다. 모델을 바꾸면 전체 재임베딩이므로 `embedding_model`을 기록한다.

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) · [AI_SYSTEMS.md](AI_SYSTEMS.md) · [DEPLOY.md](DEPLOY.md) · [adr/README.md](adr/README.md)
