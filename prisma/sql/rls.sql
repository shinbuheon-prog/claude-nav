-- claude-nav RLS 정책 (2026-10-16 초안). prisma migrate 후 수동 적용: psql $DATABASE_URL -f prisma/sql/rls.sql
-- 원칙 (docs/DB.md): 테넌트 소유 테이블은 app.tenant_id와 같은 행 + 공용(NULL) 행만 읽는다. 공용 행 쓰기는 cm_operator만.
-- 앱은 트랜잭션마다 SET LOCAL app.tenant_id = '<uuid>', app.role = '<role>' 을 실행한다.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.role', true), ''), 'member')
$$;

-- 테넌트 + 공용 행을 가진 테이블
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contents', 'assets'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_read ON %I', t, t);
    EXECUTE format('CREATE POLICY %I_read ON %I FOR SELECT USING (tenant_id = app_tenant_id() OR tenant_id IS NULL OR app_role() = ''cm_operator'')', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_write_tenant ON %I', t, t);
    EXECUTE format('CREATE POLICY %I_write_tenant ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I_write_shared ON %I', t, t);
    EXECUTE format('CREATE POLICY %I_write_shared ON %I FOR ALL USING (app_role() = ''cm_operator'') WITH CHECK (app_role() = ''cm_operator'')', t, t);
  END LOOP;
END $$;

-- 테넌트 전용 테이블
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inquiries', 'usage_uploads', 'audit_events', 'users'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant ON %I', t, t);
    EXECUTE format('CREATE POLICY %I_tenant ON %I FOR ALL USING (tenant_id = app_tenant_id() OR app_role() = ''cm_operator'') WITH CHECK (tenant_id = app_tenant_id() OR app_role() = ''cm_operator'')', t, t);
  END LOOP;
END $$;

-- P2: published 상태 전환은 사람 역할만. 서비스 계정(app.role = 'system')은 draft/review까지만.
CREATE OR REPLACE FUNCTION guard_publish() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'published' AND (OLD.status IS DISTINCT FROM 'published') AND app_role() NOT IN ('tenant_admin', 'cm_operator') THEN
    RAISE EXCEPTION 'publish requires a human admin role (P2)';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS contents_guard_publish ON contents;
CREATE TRIGGER contents_guard_publish BEFORE INSERT OR UPDATE ON contents FOR EACH ROW EXECUTE FUNCTION guard_publish();
