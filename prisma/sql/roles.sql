-- DB 역할 프로비저닝 (ADR-005). 마이그레이션이 아니라 환경을 만들 때 한 번 실행한다.
-- 실행: 마이그레이션 역할(테이블 소유자)로 접속해 psql -v app_password='...' -f prisma/sql/roles.sql
--   앱 역할(claude_nav_app): RLS를 우회할 수 없다(NOSUPERUSER NOBYPASSRLS), 소유자가 아니다, DDL 권한이 없다.
--   마이그레이션 역할: 테이블 소유자. 앱 런타임에는 쓰지 않는다(DATABASE_URL이 아니라 MIGRATION_DATABASE_URL).
-- 비밀번호는 이 파일에 쓰지 않는다. psql 변수로 넘기고 Secrets Manager에 보관한다.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claude_nav_app') THEN
    CREATE ROLE claude_nav_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
ALTER ROLE claude_nav_app NOSUPERUSER NOBYPASSRLS PASSWORD :'app_password';

GRANT USAGE ON SCHEMA public TO claude_nav_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO claude_nav_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO claude_nav_app;
-- 이후 마이그레이션이 만드는 테이블·시퀀스에도 같은 권한
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO claude_nav_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO claude_nav_app;
-- 앱 역할은 마이그레이션 이력 표에 접근하지 않는다
REVOKE ALL ON TABLE _prisma_migrations FROM claude_nav_app;
