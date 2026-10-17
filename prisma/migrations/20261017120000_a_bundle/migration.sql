-- AlterTable
ALTER TABLE "contents" ADD COLUMN     "applies_to" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "article_type" TEXT NOT NULL DEFAULT 'faq',
ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'both',
ADD COLUMN     "verified_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "official_docs" ADD COLUMN     "effective_on" TEXT,
ADD COLUMN     "fail_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "watch" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "qa_candidates" ADD COLUMN     "applies_to" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "article_type" TEXT NOT NULL DEFAULT 'faq',
ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'both';

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "claude_plan" TEXT;

-- CreateTable
CREATE TABLE "official_doc_snapshots" (
    "id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "content_hash" TEXT NOT NULL,
    "body" TEXT,
    "bytes" INTEGER NOT NULL,
    "is_baseline" BOOLEAN NOT NULL DEFAULT false,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "official_doc_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_doc_changes" (
    "id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "from_hash" TEXT NOT NULL,
    "to_hash" TEXT NOT NULL,
    "added_lines" INTEGER NOT NULL,
    "removed_lines" INTEGER NOT NULL,
    "number_changes" JSONB,
    "diff_text" TEXT,
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "official_doc_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_reconfirm" (
    "id" UUID NOT NULL,
    "content_id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "cleared_by" TEXT,
    "cleared_at" TIMESTAMP(3),
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reconfirm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_doc_candidates" (
    "id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "discovered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "official_doc_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "insight_snapshots" (
    "day" DATE NOT NULL,
    "metrics" JSONB NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "insight_snapshots_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE INDEX "official_doc_snapshots_doc_id_fetched_at_idx" ON "official_doc_snapshots"("doc_id", "fetched_at");

-- CreateIndex
CREATE INDEX "official_doc_changes_doc_id_detected_at_idx" ON "official_doc_changes"("doc_id", "detected_at");

-- CreateIndex
CREATE INDEX "content_reconfirm_status_idx" ON "content_reconfirm"("status");

-- CreateIndex
CREATE UNIQUE INDEX "content_reconfirm_content_id_change_id_key" ON "content_reconfirm"("content_id", "change_id");

-- CreateIndex
CREATE UNIQUE INDEX "official_doc_candidates_url_key" ON "official_doc_candidates"("url");

-- AddForeignKey
ALTER TABLE "official_doc_snapshots" ADD CONSTRAINT "official_doc_snapshots_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "official_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_doc_changes" ADD CONSTRAINT "official_doc_changes_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "official_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reconfirm" ADD CONSTRAINT "content_reconfirm_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reconfirm" ADD CONSTRAINT "content_reconfirm_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "official_doc_changes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

