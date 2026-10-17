-- AlterEnum
ALTER TYPE "UsageSource" ADD VALUE 'seed';

-- AlterTable
ALTER TABLE "analytics_keys" ADD COLUMN     "fail_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last4" TEXT,
ADD COLUMN     "last_collected_at" TIMESTAMP(3),
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active',
ALTER COLUMN "created_by" DROP NOT NULL;

-- AlterTable
ALTER TABLE "usage_rows" ADD COLUMN     "list_cost_cents" DECIMAL(18,6),
ADD COLUMN     "provisional" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requests" INTEGER;

-- CreateTable
CREATE TABLE "analytics_raw" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "params_key" TEXT NOT NULL DEFAULT '',
    "body" JSONB NOT NULL,
    "body_hash" TEXT NOT NULL,
    "prev_hash" TEXT,
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'api',
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_raw_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_daily_summary" (
    "tenant_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "assigned_seats" INTEGER,
    "pending_invites" INTEGER,
    "dau" INTEGER NOT NULL,
    "wau" INTEGER NOT NULL,
    "mau" INTEGER NOT NULL,
    "daily_adoption" DOUBLE PRECISION,
    "monthly_adoption" DOUBLE PRECISION,
    "by_product" JSONB,
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'api',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytics_daily_summary_pkey" PRIMARY KEY ("tenant_id","day")
);

-- CreateTable
CREATE TABLE "analytics_user_spend" (
    "tenant_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "email" TEXT,
    "name" TEXT,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "amount_cents" DECIMAL(18,6) NOT NULL,
    "list_cents" DECIMAL(18,6),
    "requests" INTEGER,
    "total_tokens" BIGINT,
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'api',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytics_user_spend_pkey" PRIMARY KEY ("tenant_id","period","user_id")
);

-- CreateTable
CREATE TABLE "analytics_adoption" (
    "tenant_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "window_days" INTEGER NOT NULL DEFAULT 30,
    "distinct_users" INTEGER NOT NULL,
    "activity_count" INTEGER,
    "extra" JSONB,
    "source" TEXT NOT NULL DEFAULT 'api',

    CONSTRAINT "analytics_adoption_pkey" PRIMARY KEY ("tenant_id","day","kind","key")
);

-- CreateTable
CREATE TABLE "analytics_group_names" (
    "tenant_id" UUID NOT NULL,
    "rbac_group_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',

    CONSTRAINT "analytics_group_names_pkey" PRIMARY KEY ("tenant_id","rbac_group_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analytics_raw_tenant_id_endpoint_day_params_key_key" ON "analytics_raw"("tenant_id", "endpoint", "day", "params_key");

-- CreateIndex
CREATE INDEX "analytics_user_spend_tenant_id_period_idx" ON "analytics_user_spend"("tenant_id", "period");

-- AddForeignKey
ALTER TABLE "analytics_raw" ADD CONSTRAINT "analytics_raw_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

