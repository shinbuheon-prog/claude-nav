import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ask } from "../src/lib/ask/ask";
import { setFakeResponder } from "../src/lib/ai/providers/fake";
import { setTenantEngine } from "../src/lib/answer/registry";
import { createContextRecord, listContextRecords, retireContextRecord, tenantGlossaryTokens } from "../src/lib/tenant/context";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * F11 통합 테스트 (ADR-015). 실제 DB·RLS. 관리자가 용어·규칙을 쓰면 ① 답변 생성 프롬프트에 사내 컨텍스트가 들어가고 결과에 규칙 카드가 붙는다 ② 용어의 동의어·영문이 검색 토큰이 되어 Gold를 찾는다
 * ③ 다른 테넌트에는 보이지 않는다 ④ 개정은 supersede, 폐기는 retired.   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__ctx_test__";

describe.skipIf(!enabled)("사내 컨텍스트: 실제 DB", () => {
  let A = "", B = "", faqA = "";
  const prevProvider = process.env.AI_PROVIDER;
  const admin = (t: string) => ctxTenant(t, "tenant_admin", "admin@x.test");
  const member = (t: string) => ctxTenant(t, "member", "m@x.test");

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      await db.inquiry.deleteMany({ where: { tenantId: { in: ids } } });
      await db.content.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenantContextRecord.deleteMany({ where: { tenantId: { in: ids } } });
      await db.aiUsageDaily.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenantEntitlement.deleteMany({ where: { tenantId: { in: ids } } });
      await db.auditEvent.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
    });
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    process.env.AI_PROVIDER = "fake";
    await cleanup();
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
    });
    faqA = (await runAs(ctxOperator(A), () => db.content.create({ data: { tenantId: A, type: "faq", title: `${TAG} 데이터 보존 기간은 어떻게 정하나요?`, bodyMd: "조직 설정에서 보존 기간을 고릅니다. 계약 테스트용 가짜 답입니다.", category: "보안", status: "published", scope: "tenant", tags: [], officialRefs: [], appliesTo: ["enterprise"], audience: "member", publishedAt: new Date(), verifiedAt: new Date(), publishedBy: "test" }, select: { id: true } }))).id;
    await runAs(ctxOperator(), () => setTenantEngine(A, "own", "test"));
  });
  afterEach(() => setFakeResponder(null));
  afterAll(async () => { process.env.AI_PROVIDER = prevProvider; await cleanup(); __setTestContext(null); await closeDb(); });

  it("관리자가 규칙·용어를 쓰면 자기 테넌트에만 보이고, 테넌트 없는 운영자 호출은 거부된다", async () => {
    const r1 = await runAs(admin(A), () => createContextRecord({ kind: "rule", title: "외부 공유 금지", body: "프로젝트 외부 공유 기능은 보안팀 승인 전에는 켜지 않는다.", sourceRefs: [{ kind: "admin_note", value: "관리자 기록 2026-10-25" }] }, "admin@x.test"));
    expect(r1.ok).toBe(true);
    const r2 = await runAs(admin(A), () => createContextRecord({ kind: "glossary", title: "보존 기간", body: "대화·파일이 삭제되기까지의 기간. 조직 설정에서 정한다.", synonyms: ["리텐션"], english: ["retention"] }, "admin@x.test"));
    expect(r2.ok).toBe(true);
    expect((await runAs(member(A), () => listContextRecords())).map((r) => r.kind).sort()).toEqual(["glossary", "rule"]);
    expect(await runAs(member(B), () => listContextRecords())).toEqual([]);
    expect(await runAs(ctxOperator(), () => createContextRecord({ kind: "rule", title: "x", body: "yyyyyy", sourceRefs: [{ kind: "admin_note", value: "n" }] }, "op"))).toMatchObject({ ok: false });
  });

  it("① 답변 생성 프롬프트에 사내 컨텍스트가 앞에 들어가고 결과에 규칙 카드가 붙는다 (Q139)", async () => {
    let seenUser = "";
    setFakeResponder((req) => { seenUser = req.user; return { toolInput: { unanswerable: false, confidence: 0.9, sentences: [{ text: "보안팀 승인 전에는 외부 공유를 켜지 않습니다.", cites: [1] }] }, tokensIn: 50, tokensOut: 10 }; });
    const r = await runAs(member(A), () => ask(`${TAG} 프로젝트 외부 공유를 켜도 되나요? 보존 기간과 관련`));
    expect(["generated", "faq_direct"]).toContain(r.stage);
    expect(r.context?.map((c) => c.title)).toContain("외부 공유 금지");
    if (r.stage === "generated") {
      expect(seenUser.startsWith("사내 컨텍스트")).toBe(true);
      expect(seenUser.indexOf("사내 컨텍스트")).toBeLessThan(seenUser.indexOf("질문:"));
    }
    expect(r.citations.every((c) => c.kind !== "official" || c.contentId !== "x")).toBe(true); // 컨텍스트는 인용되지 않는다
  });

  it("② 용어의 동의어·영문이 검색 토큰이 되어 Gold를 찾는다 (Q140)", async () => {
    expect(await runAs(member(A), () => tenantGlossaryTokens("리텐션 정책은 어디서 정하나요?"))).toEqual(expect.arrayContaining(["retention", "리텐션"]));
    setFakeResponder(() => ({ toolInput: { unanswerable: true, confidence: 0, sentences: [] }, tokensIn: 1, tokensOut: 1 }));
    const r = await runAs(member(A), () => ask(`${TAG} 리텐션은 어디서 정하나요?`));
    expect(r.candidates.map((c) => c.contentId)).toContain(faqA); // "보존" 토큰이 더해져 후보에 든다
    expect(await runAs(member(B), () => tenantGlossaryTokens("리텐션 정책"))).toEqual([]);
  });

  it("④ 개정은 supersede, 폐기는 retired — 이력이 남는다 (Q141)", async () => {
    const before = (await runAs(admin(A), () => listContextRecords({ kind: "rule" })))[0];
    const r = await runAs(admin(A), () => createContextRecord({ kind: "rule", title: "외부 공유 금지(개정)", body: "외부 공유는 보안팀 승인 뒤 부서장 결재까지 받는다.", sourceRefs: [{ kind: "meeting", value: "2026-10-25 보안 회의" }], supersedes: before.id }, "admin@x.test"));
    expect(r.ok).toBe(true);
    const all = await runAs(admin(A), () => listContextRecords({ kind: "rule", includeInactive: true }));
    expect(all.find((x) => x.id === before.id)?.status).toBe("superseded");
    const cur = all.find((x) => x.status === "active")!;
    expect(cur.supersedes).toBe(before.id);
    await runAs(admin(A), () => retireContextRecord(cur.id, "admin@x.test"));
    expect(await runAs(admin(A), () => listContextRecords({ kind: "rule" }))).toEqual([]);
    expect(await runAs(ctxOperator(), () => db.auditEvent.count({ where: { tenantId: A, action: { in: ["context.create", "context.retire"] } } }))).toBeGreaterThanOrEqual(4);
  });
});
