import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { retrieve } from "../src/lib/ask/retrieve";
import { checkTenantFaq, publishTenantFaq, TENANT_FAQ_SOURCE } from "../src/lib/tenant/faq";
import { __setTestContext, closeDb, ctxOperator, ctxSystem, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * 사내 FAQ(F5, S3-2) 통합 테스트: 관리자가 자기 테넌트에 게시 → 그 테넌트의 검색에만 보이고, 다른 테넌트·공용에는 안 보인다.
 * 사람 역할만 게시할 수 있다(DB 트리거). 실제 DB·앱 역할(RLS 비우회).   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__tfaq_test__";

describe.skipIf(!enabled)("사내 FAQ: 실제 DB", () => {
  let A = "", B = "";
  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      await db.content.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { title: { startsWith: TAG } }] } });
      await db.inquiry.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { question: { startsWith: TAG } }] } });
      await db.auditEvent.deleteMany({ where: { tenantId: { in: ids } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
    });
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
    });
  });
  afterAll(async () => {
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  const admin = (t: string) => ctxTenant(t, "tenant_admin", "admin@x.test");
  const member = (t: string) => ctxTenant(t, "member", "m@x.test");
  const faq = { question: `${TAG} 사내 VPN으로도 Claude를 쓸 수 있나요?`, answer: "네. 사내 VPN을 켠 상태에서도 Claude Enterprise 웹과 데스크톱 앱을 그대로 쓸 수 있습니다. 차단되면 네트워크팀에 문의하세요." };

  it("게이트: 길이·문구 복원·이메일/전화를 막는다 (순수 함수)", () => {
    expect(checkTenantFaq(faq)).toBeNull();
    expect(checkTenantFaq({ ...faq, question: "짧음" })).toContain("5자");
    expect(checkTenantFaq({ ...faq, answer: "짧은 답" })).toContain("10자");
    expect(checkTenantFaq({ ...faq, answer: `${faq.answer} 문의: help@example.com` })).toContain("이메일");
    expect(checkTenantFaq({ ...faq, answer: `${faq.answer} 전화 02-1234-5678` })).toContain("전화");
    expect(checkTenantFaq({ ...faq, category: "없는분류" })).toContain("분류");
  });

  it("관리자가 게시하면 자기 테넌트의 Gold가 되고, 그 테넌트 검색에만 보인다", async () => {
    const r = await runAs(admin(A), () => publishTenantFaq({ ...faq, category: "기능" }, "admin@x.test"));
    expect(r.ok).toBe(true);
    const id = (r as { ok: true; contentId: string }).contentId;
    const row = await runAs(ctxOperator(), () => db.content.findUniqueOrThrow({ where: { id } }));
    expect(row).toMatchObject({ tenantId: A, status: "published", scope: "tenant", type: "faq", category: "기능", publishedBy: "admin@x.test" });
    expect((row.sourceRefs as { filename: string }[])[0].filename).toBe(TENANT_FAQ_SOURCE);
    // A의 임직원 검색에는 보인다
    const inA = await runAs(member(A), () => retrieve("사내 VPN Claude", 20, null));
    expect(inA.some((c) => c.contentId === id)).toBe(true);
    // B의 임직원·운영자 아닌 공용 관점에는 안 보인다
    const inB = await runAs(member(B), () => retrieve("사내 VPN Claude", 20, null));
    expect(inB.some((c) => c.contentId === id)).toBe(false);
    expect(await runAs(member(B), () => db.content.count({ where: { id } }))).toBe(0);
    // 감사 이벤트는 테넌트 A에 남는다
    expect(await runAs(ctxOperator(), () => db.auditEvent.count({ where: { tenantId: A, action: "content.tenant_publish", targetId: id } }))).toBe(1);
  });

  it("담당자 확인 대기 질문에 답하면 그 질문이 '답변됨'으로 닫히고 사내 FAQ가 생긴다", async () => {
    const inq = await runAs(member(A), () => db.inquiry.create({ data: { question: `${TAG} 모바일 앱도 되나요?`, status: "needs_review", escalatedTo: "tenant_admin" } }));
    expect(inq.tenantId).toBe(A); // 기본값 app_tenant_id()
    const r = await runAs(admin(A), () => publishTenantFaq({ question: "모바일 앱도 되나요?", answer: "네. iOS·Android 앱에서 회사 계정으로 로그인하면 같은 범위로 쓸 수 있습니다.", inquiryId: inq.id }, "admin@x.test"));
    expect(r.ok).toBe(true);
    const after = await runAs(ctxOperator(), () => db.inquiry.findUniqueOrThrow({ where: { id: inq.id } }));
    expect(after.status).toBe("answered");
    expect((after.resolution as { action: string }).action).toBe("tenant_faq");
  });

  it("다른 테넌트의 질문은 닫을 수 없다 (RLS로 보이지 않음)", async () => {
    const inqB = await runAs(member(B), () => db.inquiry.create({ data: { question: `${TAG} B의 질문`, status: "needs_review" } }));
    const r = await runAs(admin(A), () => publishTenantFaq({ question: "B의 질문에 A가 답하기", answer: "이 답은 저장되면 안 됩니다. 다른 테넌트의 질문이기 때문입니다.", inquiryId: inqB.id }, "admin@x.test").catch((e) => ({ ok: false as const, message: String(e) })));
    expect(r.ok).toBe(false);
    expect((await runAs(ctxOperator(), () => db.inquiry.findUniqueOrThrow({ where: { id: inqB.id } }))).status).toBe("needs_review");
    expect(await runAs(ctxOperator(), () => db.content.count({ where: { title: "B의 질문에 A가 답하기" } }))).toBe(0); // 트랜잭션이라 FAQ도 남지 않는다
  });

  it("임직원·시스템은 게시할 수 없고(DB 트리거 P2), 운영자는 테넌트가 없어 거부된다", async () => {
    await expect(runAs(member(A), () => publishTenantFaq({ question: "임직원이 올리는 FAQ 질문", answer: "임직원은 게시할 수 없어야 합니다. 트리거가 막습니다." }, "m@x.test"))).rejects.toThrow(/publish requires a human/);
    await expect(runAs(ctxSystem(A, "job"), () => publishTenantFaq({ question: "시스템이 올리는 FAQ 질문", answer: "시스템 작업은 게시할 수 없어야 합니다. 트리거가 막습니다." }, "system"))).rejects.toThrow(/publish requires a human/);
    expect(await runAs(ctxOperator(), () => publishTenantFaq(faq, "op"))).toMatchObject({ ok: false, message: expect.stringContaining("관리자 계정") });
  });
});
