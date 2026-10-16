-- DropForeignKey
ALTER TABLE "inquiries" DROP CONSTRAINT "inquiries_tenant_id_fkey";

-- AlterTable
ALTER TABLE "contents" ADD COLUMN     "official_refs" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "inquiries" ADD COLUMN     "cache_key" TEXT,
ADD COLUMN     "candidates" JSONB,
ADD COLUMN     "cost_usd" DECIMAL(12,6),
ADD COLUMN     "resolution" JSONB,
ADD COLUMN     "stage" TEXT,
ADD COLUMN     "tokens_in" INTEGER,
ADD COLUMN     "tokens_out" INTEGER,
ADD COLUMN     "verdict" TEXT,
ADD COLUMN     "verdict_note" TEXT,
ALTER COLUMN "tenant_id" DROP NOT NULL,
ALTER COLUMN "user_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "official_docs" ADD COLUMN     "code" TEXT,
ADD COLUMN     "related_q" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "tier" TEXT,
ALTER COLUMN "summary_md" DROP NOT NULL,
ALTER COLUMN "content_hash" DROP NOT NULL,
ALTER COLUMN "last_fetched" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "inquiries_cache_key_created_at_idx" ON "inquiries"("cache_key", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "official_docs_code_key" ON "official_docs"("code");

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

