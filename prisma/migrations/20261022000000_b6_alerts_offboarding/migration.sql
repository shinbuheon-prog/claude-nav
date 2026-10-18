-- B6: 알림 발신함(분류 E)과 오프보딩 요청(분류 B). 삭제 승인은 사람 역할만(P2, 트리거).
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "tenant_id" UUID,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "channel" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "alerts_severity_check" CHECK ("severity" IN ('P1', 'P3'))
);
CREATE UNIQUE INDEX "alerts_dedupe_key_key" ON "alerts"("dedupe_key");
CREATE INDEX "alerts_sent_at_created_at_idx" ON "alerts"("sent_at", "created_at");
SELECT app_set_policies('alerts', $w$app_role() IN ('cm_operator', 'system')$w$, $w$app_role() IN ('cm_operator', 'system')$w$);

CREATE TABLE "data_exports" (
    "id" UUID NOT NULL,
    "tenant_id" UUID DEFAULT app_tenant_id(),
    "tenant_ref" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notice_date" DATE,
    "not_before" DATE,
    "storage_prefix" TEXT,
    "manifest" JSONB,
    "confirmed_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "evidence" JSONB,
    "last_error" TEXT,
    CONSTRAINT "data_exports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "data_exports_kind_check" CHECK ("kind" IN ('export', 'delete')),
    CONSTRAINT "data_exports_status_check" CHECK ("status" IN ('requested', 'ready', 'approved', 'running', 'completed', 'failed', 'cancelled'))
);
CREATE INDEX "data_exports_tenant_id_kind_idx" ON "data_exports"("tenant_id", "kind");
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
SELECT app_set_policies('data_exports', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');

-- P2: 삭제 요청이 approved로 바뀌는 것은 사람(운영자) 역할만. 시스템 작업·고객 역할은 승인할 수 없다
CREATE OR REPLACE FUNCTION guard_delete_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'delete' AND NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    IF app_role() <> 'cm_operator' THEN
      RAISE EXCEPTION 'delete approval requires a human operator (P2)';
    END IF;
    IF NEW.approved_by IS NULL OR NEW.approved_at IS NULL THEN
      RAISE EXCEPTION 'delete approval requires approved_by and approved_at';
    END IF;
  END IF;
  -- 승인되지 않은 삭제는 running·completed로 갈 수 없다
  IF NEW.kind = 'delete' AND NEW.status IN ('running', 'completed') AND NEW.approved_at IS NULL THEN
    RAISE EXCEPTION 'delete cannot run without approval (P2)';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS data_exports_guard_delete_approval ON data_exports;
CREATE TRIGGER data_exports_guard_delete_approval BEFORE INSERT OR UPDATE ON data_exports FOR EACH ROW EXECUTE FUNCTION guard_delete_approval();
