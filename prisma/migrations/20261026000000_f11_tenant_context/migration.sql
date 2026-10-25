-- F11 (ADR-015, Q137·Q141): 고객사 운영 컨텍스트 — 결정·용어·담당자·규칙. 분류 B(테넌트 전용: 자기 테넌트만, 운영자는 검증된 역할로 전체).
-- 답변 생성의 "사내 컨텍스트" 블록과 검색 토큰 확장(용어)에 쓰인다. 개정은 덮어쓰지 않고 새 행 + supersede.
CREATE TABLE "tenant_context_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL DEFAULT app_tenant_id(),
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body_md" TEXT NOT NULL,
    "synonyms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "english" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "supersedes" UUID,
    "source_refs" JSONB,
    "effective_from" DATE,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tenant_context_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_context_records_kind_check" CHECK ("kind" IN ('decision', 'glossary', 'member', 'rule')),
    CONSTRAINT "tenant_context_records_status_check" CHECK ("status" IN ('active', 'superseded', 'retired')),
    CONSTRAINT "tenant_context_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "tenant_context_records_tenant_kind_status_idx" ON "tenant_context_records"("tenant_id", "kind", "status");
SELECT app_set_policies('tenant_context_records', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
