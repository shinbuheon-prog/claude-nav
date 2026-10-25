-- ADR-014 ② (Q122·Q127): 공식 문서 헤딩 청크. 분류 C(전역 참조: 읽기 모두, 쓰기 운영자·시스템). expand만.
-- 청크는 변경된 문서만 다시 만들고(docs.index 작업, 멱등), 문서의 indexed_hash가 content_hash와 같으면 최신이다.
CREATE TABLE "official_doc_chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "doc_id" UUID NOT NULL,
    "chunk_idx" INTEGER NOT NULL,
    "heading_path" TEXT NOT NULL,
    "anchor" TEXT,
    "text" TEXT NOT NULL,
    "text_hash" TEXT NOT NULL,
    "source_hash" TEXT NOT NULL,
    "chars" INTEGER NOT NULL,
    "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce("heading_path", '') || ' ' || "text")) STORED,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "official_doc_chunks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "official_doc_chunks_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "official_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "official_doc_chunks_doc_idx_uniq" UNIQUE ("doc_id", "chunk_idx")
);
CREATE INDEX "official_doc_chunks_tsv_idx" ON "official_doc_chunks" USING GIN ("tsv");
CREATE INDEX "official_doc_chunks_text_trgm_idx" ON "official_doc_chunks" USING GIN ("text" gin_trgm_ops);
CREATE INDEX "official_doc_chunks_heading_trgm_idx" ON "official_doc_chunks" USING GIN ("heading_path" gin_trgm_ops);
SELECT app_set_policies('official_doc_chunks', 'true', $w$app_role() IN ('cm_operator', 'system')$w$);

ALTER TABLE "official_docs" ADD COLUMN "indexed_hash" TEXT;
ALTER TABLE "official_docs" ADD COLUMN "indexed_at" TIMESTAMP(3);
ALTER TABLE "official_docs" ADD COLUMN "chunk_count" INTEGER NOT NULL DEFAULT 0;
