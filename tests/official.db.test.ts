import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ask } from "../src/lib/ask/ask";
import { retrieveOfficial, retrieveOfficialByIds } from "../src/lib/ask/retrieve";
import { checkOfficialDocs } from "../src/lib/docs/check";
import type { FetchLike } from "../src/lib/docs/fetch";
import { indexPending } from "../src/lib/docs/index";
import { setFakeResponder } from "../src/lib/ai/providers/fake";
import { setFakeEngineScenario } from "../src/lib/answer/fake";
import { setTenantEngine } from "../src/lib/answer/registry";
import { __setTestContext, closeDb, ctxOperator, ctxSystem, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * ADR-014 ③ 통합 테스트 (Q123~Q125·Q127·Q128). 실제 DB. 공식 문서 하나를 수집·인덱싱한 뒤:
 *  - own 검색이 청크를 찾고(영문 키워드), 직반환은 Gold만, 공식 청크는 생성 재료 → 등급 D + 발췌 + 원문 링크
 *  - fake 엔진이 official Hit를 주면 공통 층이 같은 규칙으로 수화·검증한다
 *  - 문서가 바뀌어 청크가 교체되면 D 답변 캐시를 쓰지 않는다
 *   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__official_test__";
const CODE = "T-9201";
const URL_ = "https://support.claude.com/en/articles/99999201";
let body = "# Audit logs\n\n## Export audit logs\nAdmins can export audit logs as CSV from the Security tab for the last 180 days.\n\n## Retention\nAudit events are kept for 180 days.\n";
const fake: FetchLike = async () => ({ ok: true, status: 200, headers: { get: () => "text/markdown" }, text: async () => body });
const check = () => checkOfficialDocs({ only: [CODE], fetchImpl: fake, minIntervalMs: 0, skipDiscovery: true });

describe.skipIf(!enabled)("공식 문서 청크를 두 번째 소스로: 실제 DB", () => {
  let docId = "", tenantId = "", chunkIds: string[] = [];
  const prevProvider = process.env.AI_PROVIDER;
  const member = () => ctxTenant(tenantId, "member", "m@x.test");

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const d = await db.officialDoc.findUnique({ where: { url: URL_ } });
      if (d) { await db.officialDocSnapshot.deleteMany({ where: { docId: d.id } }); await db.officialDocChange.deleteMany({ where: { docId: d.id } }); await db.officialDoc.delete({ where: { id: d.id } }); }
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      await db.inquiry.deleteMany({ where: { tenantId: { in: ids } } });
      await db.aiUsageDaily.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenantEntitlement.deleteMany({ where: { tenantId: { in: ids } } });
      await db.auditEvent.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
      await db.job.deleteMany({ where: { type: "docs.index", createdBy: "docs.check", status: "queued" } });
    });
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    process.env.AI_PROVIDER = "fake";
    await cleanup();
    await runAs(ctxOperator(), async () => {
      docId = (await db.officialDoc.create({ data: { url: URL_, title: `${TAG} Audit logs`, code: CODE, tier: "listed", relatedQ: [] } })).id;
      tenantId = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
    });
    await runAs(ctxSystem(null, "job"), check);
    await runAs(ctxSystem(null, "job"), () => indexPending([docId]));
    chunkIds = (await runAs(ctxOperator(), () => db.officialDocChunk.findMany({ where: { docId }, orderBy: { chunkIdx: "asc" }, select: { id: true } }))).map((c) => c.id);
  });
  afterEach(() => { setFakeEngineScenario(null); setFakeResponder(null); });
  afterAll(async () => { process.env.AI_PROVIDER = prevProvider; await cleanup(); __setTestContext(null); await closeDb(); });

  it("retrieveOfficial은 영문 키워드로 청크를 찾고, 등급 D·발췌·원문 링크를 붙인다", async () => {
    const c = await runAs(member(), () => retrieveOfficial("audit logs export CSV", 8));
    const mine = c.filter((x) => x.officialRefs.includes(CODE));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine[0]).toMatchObject({ kind: "official", tier: "D", docCode: CODE });
    expect(mine[0].url).toMatch(/^https:\/\/support\.claude\.com\/en\/articles\/99999201(#.*)?$/);
    expect(mine[0].excerpt!.length).toBeLessThanOrEqual(301);
    const byId = await runAs(member(), () => retrieveOfficialByIds("audit", [chunkIds[0], "00000000-0000-0000-0000-000000000000"]));
    expect(byId.map((x) => x.contentId)).toEqual([chunkIds[0]]); // 없는 id는 빠진다
  });

  it("own: Gold가 없고 공식 청크만 있으면 직반환 없이 생성 → 등급 D, 출처에 발췌·링크, 안내 문구 (Q124·Q125·Q128)", async () => {
    await runAs(ctxOperator(), () => setTenantEngine(tenantId, "own", "test"));
    // 컨텍스트는 Gold 우선이라 공식 청크의 번호는 뒤에 온다 — 프롬프트에서 "[n] 공식 문서 발췌" 번호를 찾아 그것만 인용한다
    setFakeResponder((req) => { const n = Number(req.user.match(/\[(\d+)\] 공식 문서 발췌/)?.[1] ?? 1); return { toolInput: { unanswerable: false, confidence: 0.8, sentences: [{ text: "감사 로그는 보안 탭에서 CSV로 내보낼 수 있습니다.", cites: [n] }] }, tokensIn: 200, tokensOut: 30 }; });
    const r = await runAs(member(), () => ask(`${TAG} audit logs export CSV`));
    expect(r.stage).toBe("generated");
    expect(r.tier).toBe("D");
    expect(r.citations[0]).toMatchObject({ kind: "official", tier: "D", docCode: CODE });
    expect(r.citations[0].excerpt).toBeTruthy();
    expect(r.citations[0].url).toContain("99999201");
    expect(r.notice).toContain("공식 문서 발췌만 근거로 한 답변");
    expect(r.candidates.some((c) => c.kind === "official")).toBe(true);
  });

  it("fake 엔진이 official Hit를 주면 공통 층이 같은 규칙으로 수화·검증한다 (Q123)", async () => {
    await runAs(ctxOperator(), () => setTenantEngine(tenantId, "fake", "test"));
    setFakeEngineScenario({
      hits: [{ contentId: chunkIds[0], score: 0.9, kind: "official" }],
      generated: (_q, cands) => ({ unanswerable: false, sentences: [{ text: "공식 문서 기준 설명입니다.", cites: [cands[0].contentId] }], tokensIn: 0, tokensOut: 0, usd: 0 }),
    });
    const r = await runAs(member(), () => ask(`${TAG} fake official 질문`));
    expect(r.stage).toBe("generated"); // 공식 청크는 직반환 대상이 아니므로 바로 생성
    expect(r.tier).toBe("D");
    expect(r.citations[0].contentId).toBe(chunkIds[0]);
  });

  it("문서가 바뀌어 청크가 교체되면 옛 D 답변의 캐시를 쓰지 않는다 (Q127)", async () => {
    await runAs(ctxOperator(), () => setTenantEngine(tenantId, "fake", "test"));
    setFakeEngineScenario({ hits: [{ contentId: chunkIds[0], score: 0.9, kind: "official" }], generated: (_q, cands) => ({ unanswerable: false, sentences: [{ text: "첫 답.", cites: [cands[0].contentId] }], tokensIn: 0, tokensOut: 0, usd: 0 }) });
    const q = `${TAG} 캐시 시험 질문`;
    const first = await runAs(member(), () => ask(q));
    expect(first.stage).toBe("generated");
    expect((await runAs(member(), () => ask(q))).stage).toBe("cached");
    body = body.replace("180 days", "365 days");
    await runAs(ctxSystem(null, "job"), check);
    await runAs(ctxSystem(null, "job"), () => indexPending([docId]));
    const fresh = (await runAs(ctxOperator(), () => db.officialDocChunk.findMany({ where: { docId }, select: { id: true } }))).map((c) => c.id);
    expect(fresh).not.toContain(chunkIds[0]);
    setFakeEngineScenario({ hits: [{ contentId: fresh[0], score: 0.9, kind: "official" }], generated: (_q, cands) => ({ unanswerable: false, sentences: [{ text: "새 답.", cites: [cands[0].contentId] }], tokensIn: 0, tokensOut: 0, usd: 0 }) });
    const third = await runAs(member(), () => ask(q));
    expect(third.stage).toBe("generated"); // cached가 아니다
  });
});
