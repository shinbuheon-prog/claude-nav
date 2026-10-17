-- B5: 마스킹 사전 DB화 (T15). 분류 C(전역 참조): 읽기 모두, 쓰기 운영자·시스템.
CREATE TABLE "mask_entities" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "note" TEXT,
    "added_by" TEXT,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMP(3),
    CONSTRAINT "mask_entities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mask_entities_status_check" CHECK ("status" IN ('active', 'retired')),
    CONSTRAINT "mask_entities_name_len_check" CHECK (char_length(btrim("name")) >= 2)
);
CREATE INDEX "mask_entities_status_idx" ON "mask_entities"("status");
-- 같은 이름(대소문자 무시)의 active 행은 하나. 퇴역한 이름은 다시 등록할 수 있다
CREATE UNIQUE INDEX "mask_entities_active_name_uniq" ON "mask_entities"(lower("name")) WHERE "status" = 'active';
SELECT app_set_policies('mask_entities', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);
