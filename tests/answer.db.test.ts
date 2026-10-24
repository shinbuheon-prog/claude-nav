import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ask } from "../src/lib/ask/ask";
import { setFakeResponder } from "../src/lib/ai/providers/fake";
import { setFakeEngineScenario } from "../src/lib/answer/fake";
import { setTenantEngine } from "../src/lib/answer/registry";
import { setTenantMonthlyLimitUsd, listTenantSettings } from "../src/lib/tenant/settings";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * S1 답변 엔진 계약 테스트 (Q109·Q112·Q113·Q115). own과 fake에 같은 시나리오를 돌려 공통 층의 규칙이 엔진과 무관함을 확인한다.
 *  ① 수화되지 않는 id만 인용 → "확인 필요"  ② 다른 테넌트 content id는 수화에서 빠진다(RLS)  ③ 엔진 예외 → stage error, 다른 엔진으로 넘어가지 않음
 *  ④ inquiries.engine·계량 source 기록  ⑤ 직반환 규칙은 엔진과 무관  + storm(미구현) 설정 → engine_unavailable, 캐시 키는 엔진별
 * 실제 DB·앱 역할(RLS 비우회).   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__answer_test__";
const Q = `${TAG} 사내 VPN으로도 쓸 수 있나요?`;

describe.skipIf(!enabled)("답변 엔진 계약: 실제 DB", () => {
  let A = "", B = "", faqA = "", faqB = "";
  const member = (t: string) => ctxTenant(t, "member", "m@x.test");
  const prevProvider = process.env.AI_PROVIDER;

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      await db.inquiry.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { question: { startsWith: TAG } }] } });
      await db.content.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { title: { startsWith: TAG } }] } });
      await db.aiUsageDaily.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenantEntitlement.deleteMany({ where: { tenantId: { in: ids } } });
      await db.auditEvent.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
    });
  }
  const faq = (tenantId: string, title: string) =>
    db.content.create({ data: { tenantId, type: "faq", title, bodyMd: "답변 본문입니다. 계약 테스트용이며 실제 사실이 아닙니다.", category: "기능", status: "published", scope: "tenant", tags: [], officialRefs: [], appliesTo: ["enterprise"], audience: "member", publishedAt: new Date(), verifiedAt: new Date(), publishedBy: "test" }, select: { id: true } });

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    process.env.AI_PROVIDER = "fake";
    await cleanup();
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
    });
    faqA = (await runAs(ctxOperator(A), () => faq(A, `${TAG} 사내 VPN으로도 쓸 수 있나요?`))).id;
    faqB = (await runAs(ctxOperator(B), () => faq(B, `${TAG} B 테넌트만의 FAQ`))).id;
  });
  afterEach(() => { setFakeEngineScenario(null); setFakeResponder(null); });
  afterAll(async () => {
    process.env.AI_PROVIDER = prevProvider;
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  const engines = ["own", "fake"] as const;
  const useEngine = (e: string) => runAs(ctxOperator(), () => setTenantEngine(A, e, "test"));

  describe.each(engines)("엔진 %s", (engine) => {
    it("⑤ 제목이 같은 Gold가 있으면 직반환, inquiries.engine에 엔진이 남는다 (④)", async () => {
      await useEngine(engine);
      setFakeEngineScenario({ hits: [{ contentId: faqA, score: 0.9 }] });
      const r = await runAs(member(A), () => ask(Q));
      expect(r.stage).toBe("faq_direct");
      expect(r.engine).toBe(engine);
      expect(r.citations.map((c) => c.contentId)).toEqual([faqA]);
      const row = await runAs(ctxOperator(), () => db.inquiry.findUniqueOrThrow({ where: { id: r.inquiryId } }));
      expect(row.engine).toBe(engine);
    });

    it("② 다른 테넌트의 content id는 수화에서 빠지고 답에 들어가지 않는다", async () => {
      await useEngine(engine);
      // fake: B의 id를 섞어 돌려준다. own: 검색이 RLS 안에서 돌아 B 행을 볼 수 없다
      setFakeEngineScenario({ hits: [{ contentId: faqB, score: 0.99 }, { contentId: faqA, score: 0.5 }] });
      const r = await runAs(member(A), () => ask(`${TAG} VPN 질문 두 번째`));
      expect(r.candidates.map((c) => c.contentId)).not.toContain(faqB);
      expect(r.citations.map((c) => c.contentId)).not.toContain(faqB);
      if (engine === "fake") expect(r.reason ?? "").toMatch(/dropped_hits:1|no_candidates/);
    });

    it("① 생성 결과의 인용이 수화 집합에 없으면 '확인 필요'(no_cited_sentences)", async () => {
      await useEngine(engine);
      const q = `${TAG} 생성이 필요한 다른 질문 ${engine}`;
      // own: AI가 후보 밖 번호를 인용 → validateCitations 실패. fake: 모르는 content id 인용 → groundSentences 실패
      setFakeResponder(() => ({ toolInput: { unanswerable: false, confidence: 0.9, sentences: [{ text: "근거 없는 문장", cites: [99] }] }, tokensIn: 10, tokensOut: 5 }));
      setFakeEngineScenario({ hits: [{ contentId: faqA, score: 0.3 }], generated: { unanswerable: false, sentences: [{ text: "근거 없는 문장", cites: ["00000000-0000-0000-0000-000000000000"] }], tokensIn: 0, tokensOut: 0, usd: 0 } });
      const r = await runAs(member(A), () => ask(q));
      expect(r.stage).toBe("unanswerable");
      expect(r.reason).toMatch(/^no_cited_sentences/);
      expect(r.engine).toBe(engine);
    });

    it("③ 엔진(또는 제공자) 예외 → stage error, needs_review, 다른 엔진으로 넘어가지 않는다", async () => {
      await useEngine(engine);
      const calls: string[] = [];
      setFakeResponder(() => { throw new Error("provider down"); });
      setFakeEngineScenario({ calls, hits: [{ contentId: faqA, score: 0.3 }], throwOnGenerate: new Error("engine down") });
      const r = await runAs(member(A), () => ask(`${TAG} 예외를 내는 질문 ${engine}`));
      expect(r.stage).toBe("error");
      expect(r.engine).toBe(engine);
      const row = await runAs(ctxOperator(), () => db.inquiry.findUniqueOrThrow({ where: { id: r.inquiryId } }));
      expect(row.status).toBe("needs_review");
      expect(row.engine).toBe(engine);
      if (engine === "fake") expect(calls).toEqual(["search", "generate"]); // own은 호출되지 않았다
    });
  });

  it("④ own 생성 경로는 callStructured를 지나 ai_usage_daily(source=fake 제공자)에 계량된다", async () => {
    await useEngine("own");
    setFakeResponder(() => ({ toolInput: { unanswerable: false, confidence: 0.9, sentences: [{ text: "VPN을 켠 상태에서도 쓸 수 있습니다.", cites: [1] }] }, tokensIn: 300, tokensOut: 40 }));
    const r = await runAs(member(A), () => ask(`${TAG} VPN 생성 경로 확인`));
    expect(r.stage).toBe("generated");
    expect(r.citations.map((c) => c.contentId)).toEqual([faqA]);
    expect(r.answer).toMatch(/\[1\]$/);
    const usage = await runAs(ctxOperator(), () => db.aiUsageDaily.findMany({ where: { tenantId: A, source: "fake", purpose: "answer" } }));
    expect(usage.length).toBeGreaterThan(0);
  });

  it("Q112 storm(미구현)으로 설정된 테넌트는 캐시 외엔 '확인 필요'(engine_unavailable), 감사 기록이 남고 own으로 넘어가지 않는다", async () => {
    await useEngine("storm");
    const r = await runAs(member(A), () => ask(Q));
    expect(r.stage).toBe("unanswerable");
    expect(r.reason).toBe("engine_unavailable");
    expect(r.engine).toBe("storm");
    expect(await runAs(ctxOperator(), () => db.auditEvent.count({ where: { action: "inquiry.engine_unavailable", targetId: r.inquiryId } }))).toBe(1);
  });

  it("Q114 엔진을 바꾸면 이전 엔진의 캐시를 쓰지 않는다", async () => {
    await useEngine("own");
    const q = `${TAG} 사내 VPN으로도 쓸 수 있나요? (캐시 시험)`; // 앞 테스트와 다른 질문이어야 own 캐시가 비어 있다
    const first = await runAs(member(A), () => ask(q));
    expect(first.stage).toBe("faq_direct");
    const second = await runAs(member(A), () => ask(q));
    expect(second.stage).toBe("cached");
    await useEngine("fake");
    setFakeEngineScenario({ hits: [{ contentId: faqA, score: 0.9 }] });
    const third = await runAs(member(A), () => ask(q));
    expect(third.stage).toBe("faq_direct"); // own 캐시를 재사용하지 않고 fake로 새로 답했다
    expect(third.engine).toBe("fake");
  });

  it("Q113 운영자 설정: 허용 값만 저장, 월 상한은 양수만, 둘 다 감사 기록", async () => {
    await runAs(ctxOperator(), async () => {
      await expect(setTenantEngine(A, "foo", "op")).rejects.toThrow(/own \| storm \| fake/);
      await expect(setTenantMonthlyLimitUsd(A, 0, "op")).rejects.toThrow(/0보다/);
      await setTenantMonthlyLimitUsd(A, 12.5, "op");
      await setTenantEngine(A, "own", "op");
      const rows = await listTenantSettings();
      const a = rows.find((r) => r.id === A)!;
      expect(a).toMatchObject({ engine: "own", engineExplicit: true, monthlyLimitMicro: 12_500_000, monthlyLimitExplicit: true });
      expect(await db.auditEvent.count({ where: { tenantId: A, action: "tenant.entitlement" } })).toBeGreaterThanOrEqual(2);
    });
    // 임직원은 entitlements를 읽을 수 없다(분류 D) — 설정 화면은 운영자 전용
    await expect(runAs(member(A), () => setTenantEngine(A, "own", "m"))).rejects.toThrow();
  });
});
