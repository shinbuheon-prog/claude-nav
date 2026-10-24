import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adoptCandidates, listCandidatesForAdoption } from "../src/lib/docs/adopt";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * ADR-014 ① 채택 흐름 통합 테스트 (Q120). 실제 DB·앱 역할. 후보 → official_docs(S-###, listed, watch) + 감사 + docs.check(only) 작업. 멱등.
 *   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__adopt_test__";
const U = (n: number) => `https://support.claude.com/en/articles/9999${String(n).padStart(4, "0")}-${TAG}`;

describe.skipIf(!enabled)("공식 문서 후보 채택: 실제 DB", () => {
  let ids: string[] = [];
  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const docs = await db.officialDoc.findMany({ where: { url: { contains: TAG } }, select: { id: true } });
      await db.officialDocSnapshot.deleteMany({ where: { docId: { in: docs.map((d) => d.id) } } });
      await db.officialDoc.deleteMany({ where: { url: { contains: TAG } } });
      await db.officialDocCandidate.deleteMany({ where: { url: { contains: TAG } } });
      await db.job.deleteMany({ where: { type: "docs.check", jobKey: { startsWith: "docs.check:adopt:" }, createdBy: "test" } });
      await db.auditEvent.deleteMany({ where: { action: "docs.candidate_adopt", diff: { path: ["by"], equals: "test" } } });
    });
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
    await runAs(ctxOperator(), async () => {
      const a = await db.officialDocCandidate.create({ data: { url: U(1), title: `${TAG} Add members to your organization`, section: "Team and Enterprise plans" } });
      const b = await db.officialDocCandidate.create({ data: { url: U(2), title: `${TAG} Getting started with Cowork`, section: "Claude Cowork" } });
      const c = await db.officialDocCandidate.create({ data: { url: U(3), title: `${TAG} already registered`, section: "Identity management" } });
      await db.officialDoc.create({ data: { url: U(3), title: "기존 등록", code: `T-${TAG}`, tier: "verified", relatedQ: [] } });
      ids = [a.id, b.id, c.id];
    });
  });
  afterAll(async () => { await cleanup(); __setTestContext(null); await closeDb(); });

  it("목록은 제안(구역·키워드)을 앞세운다", async () => {
    const l = await runAs(ctxOperator(), () => listCandidatesForAdoption(500));
    const mine = l.rows.filter((r) => r.url.includes(TAG));
    expect(mine.map((r) => r.hint.suggested)).toEqual([true, true, false]); // a(구역), c(구역), b(Cowork 일반)
  });

  it("채택하면 S-### 코드의 official_docs가 생기고 감사·수집 작업이 남는다. 이미 등록된 URL은 후보만 adopted", async () => {
    const r = await runAs(ctxOperator(), () => adoptCandidates(ids, "test"));
    expect(r.adopted).toHaveLength(2);
    expect(r.adopted.every((a) => /^S-\d{3}$/.test(a.code))).toBe(true);
    expect(r.skipped).toEqual([{ id: ids[2], reason: expect.stringContaining("이미 등록된 문서") }]);
    expect(r.jobId).toBeTruthy();
    await runAs(ctxOperator(), async () => {
      const docs = await db.officialDoc.findMany({ where: { url: { in: [U(1), U(2)] } } });
      expect(docs.map((d) => [d.tier, d.watch])).toEqual([["listed", true], ["listed", true]]);
      expect(await db.officialDocCandidate.count({ where: { id: { in: ids }, status: "adopted" } })).toBe(3);
      expect(await db.auditEvent.count({ where: { action: "docs.candidate_adopt", targetId: { in: ids } } })).toBe(3);
      const job = await db.job.findUniqueOrThrow({ where: { id: r.jobId! } });
      expect((job.payload as { only: string[] }).only.sort()).toEqual(r.adopted.map((a) => a.code).sort());
    });
  });

  it("다시 채택하면 모두 건너뛰고 문서가 늘지 않는다(멱등)", async () => {
    const before = await runAs(ctxOperator(), () => db.officialDoc.count({ where: { url: { contains: TAG } } }));
    const r = await runAs(ctxOperator(), () => adoptCandidates(ids, "test"));
    expect(r.adopted).toHaveLength(0);
    expect(r.skipped).toHaveLength(3);
    expect(r.jobId).toBeNull();
    expect(await runAs(ctxOperator(), () => db.officialDoc.count({ where: { url: { contains: TAG } } }))).toBe(before);
  });

  it("임직원 컨텍스트는 채택할 수 없다(분류 C 쓰기는 운영자만)", async () => {
    const t = await runAs(ctxOperator(), () => db.tenant.create({ data: { name: `${TAG}T`, planTier: "growth", seatCount: 1 } }));
    const c = await runAs(ctxOperator(), () => db.officialDocCandidate.create({ data: { url: U(4), title: `${TAG} members`, section: "Team and Enterprise plans" } }));
    await expect(runAs(ctxTenant(t.id, "tenant_admin", "a"), () => adoptCandidates([c.id], "a"))).rejects.toThrow();
    await runAs(ctxOperator(), async () => { await db.tenant.delete({ where: { id: t.id } }); });
  });
});
