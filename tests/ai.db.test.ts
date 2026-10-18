import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MONTHLY_KEY, kstDay, kstMonthStart, usageSummary } from "../src/lib/ai/meter";
import { loadPrice } from "../src/lib/ai/pricing";
import { callStructured } from "../src/lib/ai/run";
import { setFakeResponder } from "../src/lib/ai/providers/fake";
import { AiLimitError } from "../src/lib/ai/types";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * AI 계량·한도 통합 테스트 (ADR-010, B4). fake 제공자로 실제 DB·앱 역할(RLS 비우회) 위에서 확인한다.
 *   npm run test:db   (테넌트 이름 접두사·모델 접두사로 만든 행을 직접 지운다)
 * 전체 하루 상한 시험은 오늘 이미 쌓인 실제 사용량을 기준으로 상한을 잡아 영향을 주지 않는다.
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__ai_test__";
const CALL = { purpose: "answer" as const, tier: "answer" as const, system: "s", user: "u", tool: { name: "t", description: "d", inputSchema: { type: "object" } }, maxTokens: 10 };
const TOKENS = { in: 400, out: 100 }; // fallback 단가(3/15)로 1,200 + 1,500 = 2,700 마이크로달러
const COST = 2700;

describe.skipIf(!enabled)("AI 계량·한도: 실제 DB", () => {
  let A = "", B = "";
  const fake = () => setFakeResponder(() => ({ toolInput: { ok: true }, tokensIn: TOKENS.in, tokensOut: TOKENS.out }));

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      await db.aiUsageDaily.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { model: { startsWith: "fake-" }, tenantId: null }] } });
      await db.tenantEntitlement.deleteMany({ where: { tenantId: { in: ids } } });
      await db.auditEvent.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { targetType: "ai_limit", diff: { path: ["limitMicroUsd"], equals: 7777 } }] } });
      await db.modelPrice.deleteMany({ where: { model: { startsWith: `fake-${TAG}` } } });
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
    });
  }
  async function mkTenants() {
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
    });
  }
  const asA = <T>(fn: () => Promise<T>) => runAs(ctxTenant(A, "member"), fn);
  const month = () => runAs(ctxOperator(), () => usageSummary());

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    vi.stubEnv("AI_PROVIDER", "fake");
    await cleanup();
    await mkTenants();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.stubEnv("AI_PROVIDER", "fake");
    setFakeResponder(null);
    await cleanup();
    await mkTenants();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  it("호출이 일·모델·용도·출처별 한 행에 누적되고 호출한 테넌트로 기록된다", async () => {
    fake();
    const r1 = await asA(() => callStructured(CALL));
    expect(r1).toMatchObject({ toolInput: { ok: true }, tokensIn: 400, tokensOut: 100, model: "fake-answer" });
    expect(r1.usd).toBeCloseTo(0.0027, 6);
    await asA(() => callStructured(CALL));
    const rows = await runAs(ctxOperator(), () => db.aiUsageDaily.findMany({ where: { tenantId: A } }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: "fake-answer", purpose: "answer", source: "fake", calls: 2, priceBasis: "estimate" });
    expect(Number(rows[0].tokensIn)).toBe(800);
    expect(Number(rows[0].tokensOut)).toBe(200);
    expect(Number(rows[0].costMicroUsd)).toBe(2 * COST);
    expect(rows[0].day.toISOString().slice(0, 10)).toBe(kstDay());
  });

  it("운영자(테넌트 없음)의 호출은 내부 행 하나로 누적된다 (NULL 테넌트도 한 행)", async () => {
    fake();
    await runAs(ctxOperator(), () => callStructured(CALL));
    await runAs(ctxOperator(), () => callStructured(CALL));
    const rows = await runAs(ctxOperator(), () => db.aiUsageDaily.findMany({ where: { tenantId: null, model: "fake-answer" } }));
    expect(rows).toHaveLength(1);
    expect(rows[0].calls).toBe(2);
  });

  it("호출이 예외로 끝나면 기록하지 않는다", async () => {
    setFakeResponder(() => {
      throw new Error("제공자 장애");
    });
    await expect(asA(() => callStructured(CALL))).rejects.toThrow("제공자 장애");
    expect(await runAs(ctxOperator(), () => db.aiUsageDaily.count({ where: { tenantId: A } }))).toBe(0);
  });

  it("단가는 호출 당일에 유효한 최신 행을 쓰고(변경 이력), 실측이면 실측으로 표시한다", async () => {
    const model = `fake-${TAG}m`;
    await runAs(ctxOperator(), () =>
      db.modelPrice.createMany({
        data: [
          { model, inputUsdPerMtok: 1, outputUsdPerMtok: 1, basis: "estimate", effectiveFrom: new Date("2026-01-01T00:00:00Z") },
          { model, inputUsdPerMtok: 2, outputUsdPerMtok: 4, basis: "measured", effectiveFrom: new Date("2026-06-01T00:00:00Z") },
        ],
      }),
    );
    const at = (day: string) => runAs(ctxOperator(), () => loadPrice(model, day));
    expect(await at("2026-03-01")).toMatchObject({ inUsdPerMtok: 1, basis: "estimate" });
    expect(await at("2026-07-01")).toMatchObject({ inUsdPerMtok: 2, outUsdPerMtok: 4, basis: "measured" });
    expect(await at("2025-01-01")).toMatchObject({ inUsdPerMtok: 3, basis: "estimate" }); // 시행일 이전 → 폴백
    // 이력은 지우거나 고치지 않고 행을 추가한다: 같은 모델·시행일 중복은 거부
    await expect(runAs(ctxOperator(), () => db.modelPrice.create({ data: { model, inputUsdPerMtok: 9, outputUsdPerMtok: 9, basis: "measured", effectiveFrom: new Date("2026-06-01T00:00:00Z") } }))).rejects.toThrow();
  });

  it("단가표는 운영자만 바꾸고, 고객 역할은 읽기만 한다 (분류 C)", async () => {
    const seed = await asA(() => db.modelPrice.findMany({ where: { model: "claude-sonnet-5-5" } }));
    expect(seed.length).toBeGreaterThan(0);
    await expect(asA(() => db.modelPrice.create({ data: { model: `fake-${TAG}x`, inputUsdPerMtok: 1, outputUsdPerMtok: 1, basis: "estimate", effectiveFrom: new Date("2026-01-01T00:00:00Z") } }))).rejects.toThrow();
  });

  it("테넌트는 자기 계량 행만 보고, 내부·다른 테넌트의 행은 볼 수 없다", async () => {
    fake();
    await runAs(ctxTenant(B, "member"), () => callStructured(CALL));
    await asA(() => callStructured(CALL));
    await runAs(ctxOperator(), () => callStructured(CALL));
    const seenByA = await asA(() => db.aiUsageDaily.findMany({ select: { tenantId: true } }));
    expect(seenByA.length).toBeGreaterThan(0);
    expect(seenByA.every((r) => r.tenantId === A)).toBe(true);
    // 요약(운영자)은 테넌트별로 나뉜다
    const s = await month();
    expect(s.tenants.find((t) => t.tenantId === A)).toMatchObject({ calls: 1, micro: COST });
    expect(s.tenants.find((t) => t.tenantId === B)).toMatchObject({ calls: 1, micro: COST });
    expect(s.tenants.find((t) => t.tenantId === null)!.calls).toBeGreaterThanOrEqual(1);
    expect(kstMonthStart()).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it("테넌트 월 상한: 닿으면 AiLimitError, 다른 테넌트는 영향 없고, 운영자 승인(증액) 뒤 다시 호출된다. 80%·100% 알림은 한 번씩만", async () => {
    fake();
    await runAs(ctxOperator(), () => db.tenantEntitlement.create({ data: { tenantId: A, key: MONTHLY_KEY, valueInt: 2 * COST - 100 } })); // 두 번째 호출에서 넘음
    await asA(() => callStructured(CALL)); // 2,700 → 상한의 약 50%
    await asA(() => callStructured(CALL)); // 5,400 ≥ 상한(5,300): 80%·100% 동시에 넘음
    await expect(asA(() => callStructured(CALL))).rejects.toMatchObject({ name: "AiLimitError", scope: "tenant_month" });
    await expect(asA(() => callStructured(CALL))).rejects.toBeInstanceOf(AiLimitError);
    await runAs(ctxTenant(B, "member"), () => callStructured(CALL)); // 다른 테넌트는 정상
    const events = await runAs(ctxOperator(), () => db.auditEvent.findMany({ where: { tenantId: A, targetType: "ai_limit" }, select: { action: true } }));
    expect(events.map((e) => e.action).sort()).toEqual(["ai.limit_reached", "ai.limit_warn"]);
    // 증액(운영자 승인)
    await runAs(ctxOperator(), () => db.tenantEntitlement.update({ where: { tenantId_key: { tenantId: A, key: MONTHLY_KEY } }, data: { valueInt: 100 * COST } }));
    await asA(() => callStructured(CALL));
    const after = await runAs(ctxOperator(), () => db.auditEvent.count({ where: { tenantId: A, targetType: "ai_limit" } }));
    expect(after).toBe(2); // 이미 남긴 경계는 다시 남기지 않는다
  });

  it("고객 역할은 자기 한도를 올릴 수 없다 (entitlement 쓰기는 운영자·시스템만)", async () => {
    await expect(runAs(ctxTenant(A, "tenant_admin"), () => db.tenantEntitlement.create({ data: { tenantId: A, key: MONTHLY_KEY, valueInt: 999_999_999 } }))).rejects.toThrow();
    expect(await runAs(ctxOperator(), () => db.tenantEntitlement.count({ where: { tenantId: A } }))).toBe(0);
  });

  it("전체 하루 상한: 모든 테넌트의 합이 닿으면 누구의 호출도 막힌다", async () => {
    fake();
    const t0 = new Date(Date.now() - 2000);
    const base = (await month()).today.micro;
    vi.stubEnv("AI_DAILY_LIMIT_USD", String((base + 2 * COST - 100) / 1_000_000));
    await asA(() => callStructured(CALL));
    await runAs(ctxTenant(B, "member"), () => callStructured(CALL)); // 합계가 상한을 넘음
    await expect(asA(() => callStructured(CALL))).rejects.toMatchObject({ scope: "global_day" });
    await expect(runAs(ctxOperator(), () => callStructured(CALL))).rejects.toMatchObject({ scope: "global_day" });
    await expect(runAs(ctxTenant(B, "member"), () => callStructured(CALL))).rejects.toBeInstanceOf(AiLimitError);
    // ADR-007: 전체 일 상한 80%·100% 도달은 P1 알림이 발신함에 쌓인다
    const alerts = await runAs(ctxOperator(), () => db.alert.findMany({ where: { createdAt: { gte: t0 }, kind: { in: ["ai.limit_warn", "ai.limit_reached"] } } }));
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(alerts.every((a) => a.severity === "P1" && a.subject.startsWith("[P1] AI 일 상한"))).toBe(true);
    expect(alerts.map((a) => a.body).join("")).not.toMatch(/@/);
    await runAs(ctxOperator(), async () => {
      await db.alert.deleteMany({ where: { createdAt: { gte: t0 }, kind: { in: ["ai.limit_warn", "ai.limit_reached"] } } });
      await db.job.deleteMany({ where: { type: "alerts.dispatch", createdAt: { gte: t0 } } });
    });
    // 이 시험이 남긴 전체 알림 이벤트(상한 값으로 식별)는 정리하지 않으면 실제 알림과 섞인다
    await runAs(ctxOperator(), () => db.auditEvent.deleteMany({ where: { targetType: "ai_limit", targetId: { startsWith: "global_day:" }, diff: { path: ["limitMicroUsd"], equals: base + 2 * COST - 100 } } }));
  });
});
