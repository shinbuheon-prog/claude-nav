/**
 * 모든 테이블의 RLS 분류 (docs/DB.md, ADR-005). 새 테이블은 여기에 분류를 적고 같은 마이그레이션에서 `app_set_policies`로 정책을 건다.
 * 자동 교차 테넌트 테스트(tests/tenancy.db.test.ts)가 이 표와 실제 DB를 대조해, 분류에 없거나 정책이 없는 테이블이 생기면 실패한다.
 *
 *  A  테넌트 소유 + 공용 행(tenant_id IS NULL): 읽기는 공용도, 쓰기는 자기 테넌트(공용 행은 운영자·전역 시스템 작업만)
 *  B  테넌트 전용: 자기 테넌트 행만
 *  C  전역 참조: 모두 읽기, 쓰기는 운영자·시스템
 *  D  테넌트 메타: 읽기는 자기 행, 쓰기는 운영자·자기 테넌트로 한정된 시스템
 *  E  운영자·시스템 전용
 *  child  부모 행의 가시성을 따름
 */
export type RlsClass = "A" | "B" | "C" | "D" | "E" | "child";

export const RLS_CLASSES: Record<string, RlsClass> = {
  contents: "A",
  assets: "A",
  qa_candidates: "A",
  content_reconfirm: "A",
  inquiries: "B",
  users: "B",
  audit_events: "B",
  jobs: "B",
  data_exports: "B",
  ai_usage_daily: "B",
  usage_uploads: "B",
  usage_rows: "B",
  analytics_raw: "B",
  analytics_daily_summary: "B",
  analytics_user_spend: "B",
  analytics_adoption: "B",
  analytics_group_names: "B",
  promotions: "child",
  content_embeddings: "child",
  asset_pages: "child",
  official_docs: "C",
  official_doc_embeddings: "C",
  official_doc_snapshots: "C",
  official_doc_changes: "C",
  official_doc_candidates: "C",
  official_doc_chunks: "C",
  model_prices: "C",
  mask_entities: "C",
  tenants: "D",
  analytics_keys: "D",
  subscriptions: "D",
  tenant_entitlements: "D",
  tenant_context_records: "B",
  insight_snapshots: "E",
  alerts: "E",
};
