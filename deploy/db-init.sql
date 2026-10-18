-- 검증용(compose) Postgres 초기화: 확장만 만든다(확장은 프로비저닝 몫이고 마이그레이션이 만들지 않는다 — DB.md).
-- 앱 역할은 마이그레이션 뒤에 prisma/sql/roles.sql로 만든다(운영과 같은 절차).
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
