import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __setTestContext, closeDb, ctxOperator, db } from "../src/lib/tenancy";
import { collectTenant, purgeExpiredPersonalData } from "../src/lib/analytics/collect";
import { analyticsSecretName, registerKey } from "../src/lib/analytics/keys";
import { __setSecrets, memorySecrets } from "../src/lib/secrets";
import { createMockFetch } from "../src/lib/analytics/mock";
import type { AnalyticsFetch } from "../src/lib/analytics/client";

/**
 * 수집 파이프라인 실제 DB 통합 테스트 (F3-66~78). 네트워크 없이 모의 서버로 전체 흐름을 통과시킨다.
 *   npm run test:db   (개발 DB에 임시 테넌트를 만들고 직접 지운다)
 */
const enabled = process.env.TEST_DB === "1";
const NAME = "__analytics_test__";
const NOW = new Date("2026-10-17T10:00:00Z");
const noSleep = async () => {};

describe.skipIf(!enabled)("Analytics 수집: 실제 DB", () => {
  let tid = "";
  const secrets = memorySecrets(); // 비밀 저장소는 메모리 어댑터(디스크에 키를 남기지 않는다)

  async function cleanup() {
    const ts = await db.tenant.findMany({ where: { name: NAME }, select: { id: true } });
    for (const t of ts) {
      await secrets.delete(analyticsSecretName(t.id));
      await db.analyticsKey.deleteMany({ where: { tenantId: t.id } });
      await db.analyticsDailySummary.deleteMany({ where: { tenantId: t.id } });
      await db.analyticsUserSpend.deleteMany({ where: { tenantId: t.id } });
      await db.analyticsAdoption.deleteMany({ where: { tenantId: t.id } });
      await db.analyticsGroupName.deleteMany({ where: { tenantId: t.id } });
      await db.usageUpload.deleteMany({ where: { tenantId: t.id } }); // usage_rows는 cascade
      await db.auditEvent.deleteMany({ where: { tenantId: t.id } });
      await db.tenant.delete({ where: { id: t.id } }); // analytics_raw는 cascade
    }
  }
  const counts = async () => ({
    rows: await db.usageRow.count({ where: { upload: { tenantId: tid } } }),
    summaries: await db.analyticsDailySummary.count({ where: { tenantId: tid } }),
    users: await db.analyticsUserSpend.count({ where: { tenantId: tid } }),
    adoption: await db.analyticsAdoption.count({ where: { tenantId: tid } }),
    raw: await db.analyticsRaw.count({ where: { tenantId: tid } }),
  });
  const seed = (fetchImpl: AnalyticsFetch) => collectTenant(tid, { now: NOW, source: "seed", fetchImpl, sleep: noSleep });

  beforeAll(async () => {
    __setSecrets(secrets);
    __setTestContext(ctxOperator()); // 앱 DB 역할은 RLS를 우회할 수 없으므로 운영자 컨텍스트로 준비·정리한다
    await cleanup();
    tid = (await db.tenant.create({ data: { name: NAME, planTier: "growth", seatCount: 50, claudePlan: "enterprise" } })).id;
  });
  afterAll(async () => {
    __setSecrets(null);
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  it("모의 응답이 전 섹션을 통과해 정규화 테이블에 저장된다 (400 → 최신 가능일로 줄여 재시도 포함)", async () => {
    const calls: string[] = [];
    const r = await seed(createMockFetch({ now: NOW, lagDays: 2, calls }));
    expect(Object.fromEntries(Object.entries(r.sections).map(([k, v]) => [k, v.ok]))).toEqual({ summaries: true, cost_usage: true, user_spend: true, adoption: true });
    expect(calls.filter((c) => c === "/summaries")).toHaveLength(2); // 첫 호출은 400, 줄여서 재시도
    const sums = await db.analyticsDailySummary.findMany({ where: { tenantId: tid }, orderBy: { day: "asc" } });
    expect(sums[sums.length - 1].day.toISOString().slice(0, 10)).toBe("2026-10-15"); // 최신 가능일
    expect(sums.find((s) => s.day.toISOString().slice(0, 10) === "2026-10-15")?.provisional).toBe(true);
    expect(sums.find((s) => s.day.toISOString().slice(0, 10) === "2026-10-10")?.provisional).toBe(false);
    expect(sums[0].assignedSeats).toBe(50);
    const rows = await db.usageRow.findMany({ where: { upload: { tenantId: tid } } });
    expect(rows.length).toBeGreaterThan(300); // 40일 × 3그룹 × 3제품 × 3모델에서 최신 가능일 이후는 제외
    expect(rows.every((x) => x.dept && x.model && x.product && x.costCents && x.inputTokens! > 0)).toBe(true);
    expect(rows.some((x) => x.provisional)).toBe(true);
    expect((await db.usageUpload.findMany({ where: { tenantId: tid } })).map((u) => u.source)).toEqual(["seed"]);
    expect(await db.analyticsUserSpend.count({ where: { tenantId: tid, period: "2026-10" } })).toBe(12);
    expect((await db.analyticsAdoption.groupBy({ by: ["kind"], where: { tenantId: tid }, _count: { _all: true } })).map((g) => g.kind).sort()).toEqual(["connector", "project", "skill"]);
  });

  it("같은 날 다시 수집해도 행이 중복되지 않는다", async () => {
    const before = await counts();
    await seed(createMockFetch({ now: NOW, lagDays: 2 }));
    expect(await counts()).toEqual(before);
  });

  it("값이 정정되면 원본을 덮어쓰고 이전 해시를 남기며, 사용 행도 새 값으로 바뀐다", async () => {
    const sum = async () => Number((await db.usageRow.aggregate({ where: { upload: { tenantId: tid } }, _sum: { costCents: true } }))._sum.costCents);
    const before = await sum();
    const base = createMockFetch({ now: NOW, lagDays: 2 });
    const doubled: AnalyticsFetch = async (url, init) => {
      const res = await base(url, init);
      if (!url.includes("/cost_report")) return res;
      const body = JSON.parse(await res.text());
      for (const b of body.data) for (const r of b.results) r.amount = String(Number(r.amount) * 2);
      return { ...res, text: async () => JSON.stringify(body) };
    };
    await seed(doubled);
    expect(await sum()).toBeCloseTo(before * 2, 0);
    expect(await db.analyticsRaw.count({ where: { tenantId: tid, endpoint: "cost_report", prevHash: { not: null } } })).toBeGreaterThan(30);
  });

  it("개인정보: 사용자별 응답은 원본으로 저장하지 않고, 프로젝트 원본에서 created_by·user_id를 지운다", async () => {
    expect(await db.analyticsRaw.count({ where: { tenantId: tid, endpoint: { startsWith: "user_" } } })).toBe(0);
    const raws = await db.analyticsRaw.findMany({ where: { tenantId: tid, endpoint: "adoption_project" } });
    expect(raws.length).toBeGreaterThan(0);
    const text = JSON.stringify(raws.map((x) => x.body));
    expect(text).not.toContain("demo.example");
    expect(text).not.toContain("created_by");
  });

  it("보존 기간이 지난 달은 이메일·이름만 지우고 금액·토큰은 남긴다", async () => {
    await db.analyticsUserSpend.create({ data: { tenantId: tid, period: "2024-01", userId: "old", email: "old@demo.example", name: "옛 사용자", amountCents: "1234.000000", totalTokens: BigInt(99) } });
    const n = await purgeExpiredPersonalData(tid, 13, NOW);
    expect(n).toBeGreaterThanOrEqual(1);
    const old = await db.analyticsUserSpend.findUniqueOrThrow({ where: { tenantId_period_userId: { tenantId: tid, period: "2024-01", userId: "old" } } });
    expect([old.email, old.name]).toEqual([null, null]);
    expect(Number(old.amountCents)).toBe(1234);
    // 이번 달 행은 그대로
    expect((await db.analyticsUserSpend.findFirstOrThrow({ where: { tenantId: tid, period: "2026-10" } })).email).not.toBeNull();
  });

  it("버킷이 100그룹으로 가득 차면 일부 생략을 표시한다", async () => {
    const r = await seed(createMockFetch({ now: NOW, lagDays: 2, fullBuckets: true }));
    expect(r.truncated).toBe(true);
    expect(r.sections.cost_usage.note).toContain("일부 생략");
    expect(await db.analyticsRaw.count({ where: { tenantId: tid, endpoint: "cost_report", body: { path: ["truncated"], equals: true } } })).toBeGreaterThan(0);
  });

  it("한 섹션이 실패해도 나머지는 계속한다", async () => {
    const r = await seed(createMockFetch({ now: NOW, lagDays: 2, fail: [{ suffix: "/skills", status: 500 }] }));
    expect(r.sections.adoption.ok).toBe(false);
    expect(r.sections.summaries.ok && r.sections.cost_usage.ok && r.sections.user_spend.ok).toBe(true);
  });

  it("키 등록은 검증을 통과해야 저장되고, 거부된 키는 저장되지 않는다 (F3-68)", async () => {
    const denied = await registerKey(tid, "sk-test-denied-key-0000", { fetchImpl: createMockFetch({ now: NOW, fail: [{ suffix: "/summaries", status: 403 }] }), now: NOW });
    expect(denied.ok).toBe(false);
    expect(await secrets.get(analyticsSecretName(tid))).toBeNull();
    expect(await db.analyticsKey.findUnique({ where: { tenantId: tid } })).toBeNull();
    expect((await registerKey(tid, "short", { now: NOW })).ok).toBe(false);

    const ok = await registerKey(tid, "sk-test-valid-key-1234", { fetchImpl: createMockFetch({ now: NOW, lagDays: 2 }), now: NOW });
    expect(ok).toEqual({ ok: true, last4: "1234" });
    const k = await db.analyticsKey.findUniqueOrThrow({ where: { tenantId: tid } });
    expect([k.last4, k.status, k.failCount]).toEqual(["1234", "active", 0]);
    expect(JSON.stringify(k)).not.toContain("sk-test-valid-key"); // DB에는 키 본문이 없다
    expect(await secrets.get(analyticsSecretName(tid))).toBe("sk-test-valid-key-1234"); // 키는 비밀 저장소에 있다
    expect(k.secretArn).toBe(`secret:${analyticsSecretName(tid)}`);
  });

  it("실수집: 키가 거부되면 '확인 필요'로 멈추고, 이후엔 건너뛰며, 강제 재시도가 복구한다 (F3-77)", async () => {
    const good = await collectTenant(tid, { now: NOW, fetchImpl: createMockFetch({ now: NOW, lagDays: 2 }), sleep: noSleep });
    expect(good.skipped).toBeUndefined();
    expect((await db.analyticsKey.findUniqueOrThrow({ where: { tenantId: tid } })).lastCollectedAt).not.toBeNull();

    const bad = await collectTenant(tid, { now: NOW, fetchImpl: createMockFetch({ now: NOW, lagDays: 2, fail: [{ suffix: "/cost_report", status: 401 }] }), sleep: noSleep });
    expect(bad.authFailed).toBe(true);
    expect((await db.analyticsKey.findUniqueOrThrow({ where: { tenantId: tid } })).status).toBe("invalid");

    const skipped = await collectTenant(tid, { now: NOW, fetchImpl: createMockFetch({ now: NOW, lagDays: 2 }), sleep: noSleep });
    expect(skipped.skipped).toContain("키 확인 필요");

    const forced = await collectTenant(tid, { now: NOW, force: true, fetchImpl: createMockFetch({ now: NOW, lagDays: 2 }), sleep: noSleep });
    expect(forced.skipped).toBeUndefined();
    expect((await db.analyticsKey.findUniqueOrThrow({ where: { tenantId: tid } })).status).toBe("active");
  });

  it("연속 3회 모든 섹션이 실패하면 건너뛴다", async () => {
    const down = createMockFetch({ now: NOW, lagDays: 2, fail: [{ suffix: "/summaries", status: 500 }, { suffix: "/cost_report", status: 500 }, { suffix: "/user_cost_report", status: 500 }, { suffix: "/projects", status: 500 }, { suffix: "/skills", status: 500 }, { suffix: "/connectors", status: 500 }] });
    for (let i = 1; i <= 3; i++) {
      const r = await collectTenant(tid, { now: NOW, fetchImpl: down, sleep: noSleep });
      expect(Object.values(r.sections).every((s) => !s.ok)).toBe(true);
      expect((await db.analyticsKey.findUniqueOrThrow({ where: { tenantId: tid } })).failCount).toBe(i);
    }
    const r = await collectTenant(tid, { now: NOW, fetchImpl: createMockFetch({ now: NOW, lagDays: 2 }), sleep: noSleep });
    expect(r.skipped).toContain("연속 3회");
  });
});
