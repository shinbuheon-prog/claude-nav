-- B1 테넌트 격리 (ADR-005, 2026-10-18)
-- 이 마이그레이션이 RLS 정책의 단일 원천이다 (prisma/sql/rls.sql은 대체됨).
-- 앱 DB 역할은 RLS를 우회할 수 없는 비소유자여야 한다(prisma/sql/roles.sql). 이 파일은 마이그레이션 역할이 실행한다.

-- 마이그레이션 세션은 운영자 권한으로 백필한다 (세션 단위 설정, 연결이 닫히면 사라짐)
SELECT set_config('app.role', 'cm_operator', false);

-- ───────── 1. 세션 변수와 판정 함수 ─────────
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.role', true), ''), 'member')
$$;
-- 운영자 또는 "테넌트 없는" 시스템 작업(전 테넌트 대상 배치)
CREATE OR REPLACE FUNCTION app_is_privileged() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT app_role() = 'cm_operator' OR (app_role() = 'system' AND app_tenant_id() IS NULL)
$$;
-- 행이 보이는가. shared_ok = 공용 행(tenant_id IS NULL)도 허용하는 분류(A)
CREATE OR REPLACE FUNCTION app_row_visible(row_tenant uuid, shared_ok boolean) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT app_is_privileged()
      OR (row_tenant IS NOT NULL AND row_tenant = app_tenant_id())
      OR (shared_ok AND row_tenant IS NULL)
$$;
-- 테넌트 메타(분류 D)의 쓰기: 운영자, 또는 자기 테넌트로 한정된 시스템 작업
CREATE OR REPLACE FUNCTION app_can_write_meta(row_tenant uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT app_role() = 'cm_operator'
      OR (app_role() = 'system' AND (app_tenant_id() IS NULL OR row_tenant = app_tenant_id()))
$$;

-- ───────── 2. 열 추가와 백필 ─────────
ALTER TABLE "content_reconfirm" ADD COLUMN "tenant_id" UUID;
ALTER TABLE "qa_candidates" ADD COLUMN "tenant_id" UUID;
ALTER TABLE "usage_rows" ADD COLUMN "tenant_id" UUID;

UPDATE "content_reconfirm" r SET tenant_id = c.tenant_id FROM "contents" c WHERE c.id = r.content_id;
UPDATE "qa_candidates" q SET tenant_id = a.tenant_id FROM "assets" a WHERE a.id = q.asset_id;
UPDATE "usage_rows" r SET tenant_id = u.tenant_id FROM "usage_uploads" u WHERE u.id = r.upload_id;
ALTER TABLE "usage_rows" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX "content_reconfirm_tenant_id_idx" ON "content_reconfirm"("tenant_id");
CREATE INDEX "qa_candidates_tenant_id_idx" ON "qa_candidates"("tenant_id");
CREATE INDEX "usage_rows_tenant_id_date_idx" ON "usage_rows"("tenant_id", "date");

-- 세션의 테넌트를 기본값으로: 테넌트 세션이 tenant_id를 빠뜨려도 자기 테넌트로 들어가고,
-- 운영자 세션(테넌트 없음)은 NULL(공용)이 된다
ALTER TABLE "contents" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();
ALTER TABLE "assets" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();
ALTER TABLE "qa_candidates" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();
ALTER TABLE "content_reconfirm" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();
ALTER TABLE "inquiries" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();
ALTER TABLE "audit_events" ALTER COLUMN "tenant_id" SET DEFAULT app_tenant_id();

-- ───────── 3. 정책 적용 도구 ─────────
-- 표에 RLS를 켜고(FORCE), 기존 정책을 모두 지운 뒤 읽기·쓰기 정책을 만든다. 새 테이블은 이 함수로 분류를 정한다.
CREATE OR REPLACE FUNCTION app_set_policies(tbl regclass, read_expr text, write_expr text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE pol record;
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = (SELECT relname FROM pg_class WHERE oid = tbl) LOOP
    EXECUTE format('DROP POLICY %I ON %s', pol.policyname, tbl);
  END LOOP;
  EXECUTE format('CREATE POLICY rls_select ON %s FOR SELECT USING (%s)', tbl, read_expr);
  EXECUTE format('CREATE POLICY rls_insert ON %s FOR INSERT WITH CHECK (%s)', tbl, write_expr);
  EXECUTE format('CREATE POLICY rls_update ON %s FOR UPDATE USING (%s) WITH CHECK (%s)', tbl, write_expr, write_expr);
  EXECUTE format('CREATE POLICY rls_delete ON %s FOR DELETE USING (%s)', tbl, write_expr);
END $$;

-- ───────── 4. 분류별 정책 (docs/DB.md) ─────────
-- A. 테넌트 소유 + 공용 행: 읽기는 공용도 허용, 쓰기는 자기 테넌트(공용 행은 운영자·전역 시스템 작업만)
SELECT app_set_policies('contents', 'app_row_visible(tenant_id, true)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('assets', 'app_row_visible(tenant_id, true)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('qa_candidates', 'app_row_visible(tenant_id, true)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('content_reconfirm', 'app_row_visible(tenant_id, true)', 'app_row_visible(tenant_id, false)');

-- B. 테넌트 전용: 자기 테넌트 행만(운영자·전역 시스템 작업 제외). tenant_id가 NULL인 행은 운영자·전역 작업만 본다
SELECT app_set_policies('inquiries', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('users', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('audit_events', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('usage_uploads', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('usage_rows', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('analytics_raw', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('analytics_daily_summary', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('analytics_user_spend', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('analytics_adoption', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');
SELECT app_set_policies('analytics_group_names', 'app_row_visible(tenant_id, false)', 'app_row_visible(tenant_id, false)');

-- 자식 테이블: 부모 행의 가시성을 따른다 (contents → promotions·content_embeddings, assets → asset_pages)
SELECT app_set_policies('promotions',
  'EXISTS (SELECT 1 FROM contents c WHERE c.id = content_id AND app_row_visible(c.tenant_id, true))',
  'EXISTS (SELECT 1 FROM contents c WHERE c.id = content_id AND app_row_visible(c.tenant_id, false))');
SELECT app_set_policies('content_embeddings',
  'EXISTS (SELECT 1 FROM contents c WHERE c.id = content_id AND app_row_visible(c.tenant_id, true))',
  'EXISTS (SELECT 1 FROM contents c WHERE c.id = content_id AND app_row_visible(c.tenant_id, false))');
SELECT app_set_policies('asset_pages',
  'EXISTS (SELECT 1 FROM assets a WHERE a.id = asset_id AND app_row_visible(a.tenant_id, true))',
  'EXISTS (SELECT 1 FROM assets a WHERE a.id = asset_id AND app_row_visible(a.tenant_id, false))');

-- C. 전역 참조: 모두 읽기, 쓰기는 운영자·시스템 작업
SELECT app_set_policies('official_docs', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
SELECT app_set_policies('official_doc_embeddings', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
SELECT app_set_policies('official_doc_snapshots', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
SELECT app_set_policies('official_doc_changes', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
SELECT app_set_policies('official_doc_candidates', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);

-- D. 테넌트 메타: 읽기는 자기 행, 쓰기는 운영자·자기 테넌트로 한정된 시스템 작업
SELECT app_set_policies('tenants', 'app_row_visible(id, false)', 'app_can_write_meta(id)');
SELECT app_set_policies('analytics_keys', 'app_row_visible(tenant_id, false)', 'app_can_write_meta(tenant_id)');
SELECT app_set_policies('subscriptions', 'app_row_visible(tenant_id, false)', 'app_can_write_meta(tenant_id)');

-- E. 운영자·시스템 전용
SELECT app_set_policies('insight_snapshots', $w$app_role() IN ('cm_operator', 'system')$w$, $w$app_role() IN ('cm_operator', 'system')$w$);

-- ───────── 5. P2: published 전환은 사람 역할만 ─────────
CREATE OR REPLACE FUNCTION guard_publish() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'published' AND (OLD.status IS DISTINCT FROM 'published') AND app_role() NOT IN ('tenant_admin', 'cm_operator') THEN
    RAISE EXCEPTION 'publish requires a human admin role (P2)';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS contents_guard_publish ON contents;
CREATE TRIGGER contents_guard_publish BEFORE INSERT OR UPDATE ON contents FOR EACH ROW EXECUTE FUNCTION guard_publish();
