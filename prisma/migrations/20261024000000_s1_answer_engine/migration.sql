-- S1 (Q111): 답변 엔진 선택. tenant_entitlements에 문자열 값 열(value_int는 NULL 허용), inquiries에 답한 엔진 이름.
-- 분류는 그대로(tenant_entitlements D, inquiries B). 파괴적 변경 없음(expand만).
ALTER TABLE "tenant_entitlements" ADD COLUMN "value_text" TEXT;
ALTER TABLE "tenant_entitlements" ALTER COLUMN "value_int" DROP NOT NULL;
ALTER TABLE "inquiries" ADD COLUMN "engine" TEXT NOT NULL DEFAULT 'own';
