import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { checkOfficialDocs } from "../src/lib/docs/check";
import type { FetchLike } from "../src/lib/docs/fetch";
import { indexPending, indexStatus, pendingDocIds } from "../src/lib/docs/index";
import { docsIndexHandler, enqueueIndexIfNeeded } from "../src/lib/jobs/handlers";
import { __setTestContext, closeDb, ctxOperator, ctxSystem, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * ADR-014 ② 청크 인덱싱 통합 테스트 (Q122·Q127). 실제 DB. 가짜 fetch로 문서를 수집한 뒤 청크가 생기고, 변경되면 다시 만들어지며, 변경이 없으면 건너뛴다.
 *   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__index_test__";
const CODE = "T-9101";
const URL_ = "https://support.claude.com/en/articles/99999101";
let body = "# Seats\n\n## Add members\nOwners and admins can invite members from the console.\n\n## Audit logs\nExport audit logs as CSV from Security settings.\n";
const fake: FetchLike = async () => ({ ok: true, status: 200, headers: { get: () => "text/markdown" }, text: async () => body });
const check = () => checkOfficialDocs({ only: [CODE], fetchImpl: fake, minIntervalMs: 0, skipDiscovery: true });

describe.skipIf(!enabled)("공식 문서 청크 인덱싱: 실제 DB", () => {
  let docId = "";
  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const d = await db.officialDoc.findUnique({ where: { url: URL_ } });
      if (d) { await db.officialDocSnapshot.deleteMany({ where: { docId: d.id } }); await db.officialDocChange.deleteMany({ where: { docId: d.id } }); await db.officialDoc.delete({ where: { id: d.id } }); }
      await db.job.deleteMany({ where: { type: "docs.index", createdBy: "docs.check", status: "queued" } });
    });
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
    docId = (await runAs(ctxOperator(), () => db.officialDoc.create({ data: { url: URL_, title: `${TAG} Seats`, code: CODE, tier: "listed", relatedQ: [] } }))).id;
  });
  afterAll(async () => { await cleanup(); __setTestContext(null); await closeDb(); });

  it("수집 전에는 대상이 아니고, 기준선 수집 뒤 대기 상태가 된다", async () => {
    expect(await runAs(ctxSystem(), () => pendingDocIds([docId]))).toEqual([]);
    await runAs(ctxSystem(null, "job"), check);
    expect(await runAs(ctxSystem(), () => pendingDocIds([docId]))).toEqual([docId]);
  });

  it("인덱싱하면 헤딩 청크가 생기고 문서의 indexed_hash·chunk_count가 채워진다. 다시 돌리면 건너뛴다", async () => {
    const r = await runAs(ctxSystem(null, "job"), () => indexPending([docId]));
    expect(r.indexed).toEqual([{ code: CODE, chunks: 2 }]); // "# Seats" 절은 본문이 없어 청크가 되지 않는다
    const rows = await runAs(ctxOperator(), () => db.officialDocChunk.findMany({ where: { docId }, orderBy: { chunkIdx: "asc" } }));
    expect(rows.map((c) => c.headingPath)).toEqual([`${TAG} Seats > Seats > Add members`, `${TAG} Seats > Seats > Audit logs`]);
    expect(rows[0].anchor).toBe("add-members");
    const doc = await runAs(ctxOperator(), () => db.officialDoc.findUniqueOrThrow({ where: { id: docId } }));
    expect(doc.chunkCount).toBe(2);
    expect(doc.indexedHash).toBe(doc.contentHash);
    const again = await runAs(ctxSystem(null, "job"), () => indexPending([docId]));
    expect(again.candidates).toBe(0);
  });

  it("전문검색(tsv)·trigram으로 청크를 찾을 수 있고, 임직원도 읽을 수 있다(분류 C)", async () => {
    const t = await runAs(ctxOperator(), () => db.tenant.create({ data: { name: `${TAG}T`, planTier: "growth", seatCount: 1 } }));
    const hits = await runAs(ctxTenant(t.id, "member", "m"), () => db.$queryRaw<{ heading_path: string }[]>(Prisma.sql`
      SELECT heading_path FROM official_doc_chunks WHERE doc_id = ${docId}::uuid AND tsv @@ plainto_tsquery('english', 'audit log export') ORDER BY ts_rank(tsv, plainto_tsquery('english', 'audit log export')) DESC`));
    expect(hits[0].heading_path).toContain("Audit logs");
    await expect(runAs(ctxTenant(t.id, "member", "m"), () => db.officialDocChunk.deleteMany({ where: { docId } }))).resolves.toMatchObject({ count: 0 }); // 쓰기는 막힌다(RLS)
    await runAs(ctxOperator(), async () => { await db.tenant.delete({ where: { id: t.id } }); });
  });

  it("문서가 바뀌면 docs.check가 docs.index를 등록하고, 인덱싱이 청크를 교체한다 (Q127)", async () => {
    body = "# Seats\n\n## Add members\nOwners, admins and team leads can invite members.\n\n## Audit logs\nExport audit logs as CSV.\n\n## Retention\nRetention is configured per organization.\n";
    const report = await runAs(ctxSystem(null, "job"), check);
    expect(report.changed).toHaveLength(1);
    const q = await runAs(ctxSystem(null, "job"), () => enqueueIndexIfNeeded(report));
    expect(q).not.toBeNull();
    expect(await runAs(ctxOperator(), () => db.job.count({ where: { type: "docs.index", status: "queued" } }))).toBeGreaterThan(0);
    expect(await runAs(ctxSystem(null, "job"), () => enqueueIndexIfNeeded({ baselines: [], changed: [] }))).toBeNull();
    const job = { id: "j", type: "docs.index", tenantId: null, payload: { docIds: [docId] }, attempts: 1, maxAttempts: 3 };
    const ir = await runAs(ctxSystem(null, "job"), () => docsIndexHandler(job));
    expect(ir.ok).toBe(true);
    const rows = await runAs(ctxOperator(), () => db.officialDocChunk.findMany({ where: { docId }, orderBy: { chunkIdx: "asc" } }));
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.headingPath).some((h) => h.endsWith("Retention"))).toBe(true);
    expect(new Set(rows.map((r) => r.sourceHash)).size).toBe(1);
    expect(await runAs(ctxSystem(), () => pendingDocIds([docId]))).toEqual([]); // 이 문서는 최신. 전체 pending은 개발 DB의 다른 문서에 달려 있다
    const s = await runAs(ctxOperator(), indexStatus);
    expect(s.chunks).toBeGreaterThanOrEqual(3);
  });
});
