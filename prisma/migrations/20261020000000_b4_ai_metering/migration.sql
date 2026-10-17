-- B4: AI 계량·단가·한도 (ADR-003·010). ai_usage_daily=분류 B, model_prices=분류 C, tenant_entitlements=분류 D.
CREATE TABLE "ai_usage_daily" (
    "id" UUID NOT NULL,
    "tenant_id" UUID DEFAULT app_tenant_id(),
    "day" DATE NOT NULL,
    "model" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "tokens_in" BIGINT NOT NULL DEFAULT 0,
    "tokens_out" BIGINT NOT NULL DEFAULT 0,
    "cost_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "price_basis" TEXT NOT NULL DEFAULT 'estimate',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_usage_daily_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_usage_daily_basis_check" CHECK ("price_basis" IN ('measured', 'estimate'))
);
CREATE INDEX "ai_usage_daily_day_idx" ON "ai_usage_daily"("day");
CREATE INDEX "ai_usage_daily_tenant_id_day_idx" ON "ai_usage_daily"("tenant_id", "day");
-- 같은 (테넌트 또는 내부)·일·모델·용도·출처는 한 행에 누적한다. tenant_id가 NULL인 행도 하나로 묶이도록 COALESCE
CREATE UNIQUE INDEX "ai_usage_daily_key" ON "ai_usage_daily"((COALESCE("tenant_id"::text, '')), "day", "model", "purpose", "source");
ALTER TABLE "ai_usage_daily" ADD CONSTRAINT "ai_usage_daily_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
SELECT app_set_policies('ai_usage_daily', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');

CREATE TABLE "model_prices" (
    "id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "input_usd_per_mtok" DECIMAL(12,4) NOT NULL,
    "output_usd_per_mtok" DECIMAL(12,4) NOT NULL,
    "basis" TEXT NOT NULL,
    "effective_from" DATE NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "model_prices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "model_prices_basis_check" CHECK ("basis" IN ('measured', 'estimate'))
);
CREATE UNIQUE INDEX "model_prices_model_effective_from_key" ON "model_prices"("model", "effective_from");
SELECT app_set_policies('model_prices', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
-- 지금까지 코드에 박혀 있던 단가를 첫 행으로 옮긴다 (Sonnet: 실측, Haiku: 공식 확인 전 추정)
INSERT INTO "model_prices" ("id", "model", "input_usd_per_mtok", "output_usd_per_mtok", "basis", "effective_from", "note") VALUES
  (gen_random_uuid(), 'claude-sonnet-5-5', 2, 10, 'measured', '2026-09-16', '영업 폴더 규칙 문서의 2026-09 단가'),
  (gen_random_uuid(), 'claude-haiku-5-5', 1, 5, 'estimate', '2026-09-16', '공식 확인 전 추정값');

CREATE TABLE "tenant_entitlements" (
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value_int" BIGINT NOT NULL,
    "note" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_entitlements_pkey" PRIMARY KEY ("tenant_id", "key")
);
ALTER TABLE "tenant_entitlements" ADD CONSTRAINT "tenant_entitlements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
SELECT app_set_policies('tenant_entitlements', 'app_row_visible(tenant_id, false)', 'app_can_write_meta(tenant_id)');
