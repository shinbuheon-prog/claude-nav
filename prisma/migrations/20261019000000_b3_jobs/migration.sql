-- B3: 비동기 작업 큐 (ADR-006). RLS 분류 B(테넌트 전용, tenant_id NULL = 전역 작업은 운영자·전역 시스템만).
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "tenant_id" UUID DEFAULT app_tenant_id(),
    "job_key" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by" TEXT,
    "locked_until" TIMESTAMP(3),
    "result" JSONB,
    "last_error" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jobs_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed'))
);

CREATE INDEX "jobs_status_run_at_idx" ON "jobs"("status", "run_at");
CREATE INDEX "jobs_tenant_id_type_created_at_idx" ON "jobs"("tenant_id", "type", "created_at");
-- 같은 작업 키의 진행 중 작업은 하나만(중복 클릭·중복 스케줄 방지). 끝난 작업은 같은 키로 다시 등록할 수 있다
CREATE UNIQUE INDEX "jobs_active_key_uniq" ON "jobs"("job_key") WHERE "job_key" IS NOT NULL AND "status" IN ('queued', 'running');

ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

SELECT app_set_policies('jobs', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
