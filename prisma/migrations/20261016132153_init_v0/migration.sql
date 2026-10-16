-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('cm_operator', 'tenant_admin', 'member');

-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('faq', 'guide', 'prompt', 'usecase', 'skill');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('draft', 'review', 'published', 'retired');

-- CreateEnum
CREATE TYPE "Scope" AS ENUM ('personal', 'dept', 'tenant');

-- CreateEnum
CREATE TYPE "InquiryStatus" AS ENUM ('answered', 'needs_review', 'escalated');

-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('pending', 'accepted', 'rejected');

-- CreateEnum
CREATE TYPE "UsageSource" AS ENUM ('analytics_api', 'csv_upload');

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "plan_tier" TEXT NOT NULL,
    "seat_count" INTEGER NOT NULL,
    "retention_months" INTEGER NOT NULL DEFAULT 13,
    "log_optin" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "cognito_sub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "dept" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_keys" (
    "tenant_id" UUID NOT NULL,
    "secret_arn" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "analytics_keys_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "contents" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "type" "ContentType" NOT NULL,
    "title" TEXT NOT NULL,
    "body_md" TEXT NOT NULL,
    "source_asset_id" UUID,
    "source_content_id" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "scope" "Scope" NOT NULL DEFAULT 'personal',
    "valid_from" TIMESTAMP(3),
    "superseded_by" UUID,
    "tags" TEXT[],
    "category" TEXT,
    "source_refs" JSONB,
    "author_id" UUID,
    "published_by" TEXT,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_embeddings" (
    "content_id" UUID NOT NULL,
    "chunk_idx" INTEGER NOT NULL,
    "chunk_text" TEXT NOT NULL,
    "embedding_model" TEXT NOT NULL,
    "embedding" vector(1024) NOT NULL,

    CONSTRAINT "content_embeddings_pkey" PRIMARY KEY ("content_id","chunk_idx")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "s3_key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "page_count" INTEGER,
    "doc_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'uploaded',
    "error" TEXT,
    "uploaded_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_pages" (
    "asset_id" UUID NOT NULL,
    "page_no" INTEGER NOT NULL,
    "title" TEXT,
    "text" TEXT NOT NULL,

    CONSTRAINT "asset_pages_pkey" PRIMARY KEY ("asset_id","page_no")
);

-- CreateTable
CREATE TABLE "qa_candidates" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "page_no" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "category" TEXT,
    "confidence" DOUBLE PRECISION,
    "needs_validity_tag" BOOLEAN NOT NULL DEFAULT false,
    "validity_hints" JSONB,
    "mask_hints" JSONB,
    "status" "CandidateStatus" NOT NULL DEFAULT 'pending',
    "merged_into_id" UUID,
    "content_id" UUID,
    "reviewer_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qa_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_docs" (
    "id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary_md" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "last_fetched" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "official_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_doc_embeddings" (
    "doc_id" UUID NOT NULL,
    "chunk_idx" INTEGER NOT NULL,
    "chunk_text" TEXT NOT NULL,
    "embedding_model" TEXT NOT NULL,
    "embedding" vector(1024) NOT NULL,

    CONSTRAINT "official_doc_embeddings_pkey" PRIMARY KEY ("doc_id","chunk_idx")
);

-- CreateTable
CREATE TABLE "inquiries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "answer_md" TEXT,
    "citations" JSONB,
    "status" "InquiryStatus" NOT NULL,
    "escalated_to" "Role",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_uploads" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source" "UsageSource" NOT NULL,
    "asset_id" UUID,
    "schema_version" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "data_refreshed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_rows" (
    "id" BIGSERIAL NOT NULL,
    "upload_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "user_email" TEXT,
    "dept" TEXT,
    "product" TEXT,
    "model" TEXT,
    "input_tokens" BIGINT,
    "output_tokens" BIGINT,
    "cost_cents" DECIMAL(18,6),
    "raw_json" JSONB,

    CONSTRAINT "usage_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "content_id" UUID NOT NULL,
    "from_scope" "Scope" NOT NULL,
    "to_scope" "Scope" NOT NULL,
    "approved_by" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" BIGSERIAL NOT NULL,
    "tenant_id" UUID,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "diff" JSONB,
    "ip" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "tenant_id" UUID NOT NULL,
    "tier" TEXT NOT NULL,
    "started_at" DATE NOT NULL,
    "renew_at" DATE NOT NULL,
    "invoice_ref" TEXT,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_cognito_sub_key" ON "users"("cognito_sub");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_email_key" ON "users"("tenant_id", "email");

-- CreateIndex
CREATE INDEX "contents_tenant_id_type_status_idx" ON "contents"("tenant_id", "type", "status");

-- CreateIndex
CREATE INDEX "qa_candidates_status_idx" ON "qa_candidates"("status");

-- CreateIndex
CREATE UNIQUE INDEX "official_docs_url_key" ON "official_docs"("url");

-- CreateIndex
CREATE INDEX "inquiries_tenant_id_status_idx" ON "inquiries"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "usage_rows_upload_id_date_idx" ON "usage_rows"("upload_id", "date");

-- CreateIndex
CREATE INDEX "audit_events_tenant_id_at_idx" ON "audit_events"("tenant_id", "at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_keys" ADD CONSTRAINT "analytics_keys_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contents" ADD CONSTRAINT "contents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_embeddings" ADD CONSTRAINT "content_embeddings_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_pages" ADD CONSTRAINT "asset_pages_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qa_candidates" ADD CONSTRAINT "qa_candidates_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_doc_embeddings" ADD CONSTRAINT "official_doc_embeddings_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "official_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_uploads" ADD CONSTRAINT "usage_uploads_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_rows" ADD CONSTRAINT "usage_rows_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "usage_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
