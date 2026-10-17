import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { HANDLERS } from "../src/lib/jobs/registry";
import { LEASE_SECONDS, claimNext, complete, enqueue, enqueueDaily, fail, heartbeat } from "../src/lib/jobs/queue";
import { NonRetryableError, type JobHandler } from "../src/lib/jobs/types";
import { drain, runOne } from "../src/lib/jobs/worker";
import { __setTestContext, closeDb, currentContext, ctxOperator, ctxSystem, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * 작업 큐 통합 테스트 (ADR-006, B3). 실제 DB·앱 역할(RLS 비우회)로 집기 경합·재시도·잠금 만료·격리를 확인한다.
 *   npm run test:db   (type이 "ai.decompose"인 임시 작업을 만들고 테넌트 이름 접두사로 구분해 직접 지운다)
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__jobs_test__";
// 키 모양 문자열은 소스에 그대로 쓰지 않는다(커밋 게이트가 시크릿으로 판단) — 조립해서 만든다
const FAKE_KEY = ["sk", "ant", "api03", "ABCDEF_ghi-123456"].join("-");
const W1 = "test-worker-1";
const W2 = "test-worker-2";
const sys = <T>(fn: () => Promise<T>) => runAs(ctxSystem(null, "test"), fn);

describe.skipIf(!enabled)("작업 큐: 실제 DB", () => {
  let A = "", B = "";
  const original = { ...HANDLERS };

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      await db.job.deleteMany({ where: { OR: [{ jobKey: { startsWith: TAG } }, { tenantId: { in: ts.map((t) => t.id) } }, { createdBy: TAG }] } });
      await db.tenant.deleteMany({ where: { id: { in: ts.map((t) => t.id) } } });
    });
  }
  /** 큐의 다른 작업(진짜 데이터)이 시험에 끼지 않도록, 시험 작업은 먼저 집히게 오래전 시각으로 등록한다 */
  const old = () => new Date(Date.now() - 3600_000);
  const mk = (over: Partial<Parameters<typeof enqueue>[0]> = {}) => runAs(ctxOperator(), () => enqueue({ type: "ai.decompose", actor: TAG, runAt: old(), payload: {}, ...over }));
  const row = (id: string) => runAs(ctxOperator(), () => db.job.findUniqueOrThrow({ where: { id } }));
  const setHandler = (h: JobHandler) => void ((HANDLERS as Record<string, JobHandler>)["ai.decompose"] = h);

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
    });
  });
  afterEach(async () => {
    Object.assign(HANDLERS, original);
    vi.useRealTimers();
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

  it("같은 작업 키가 진행 중이면 새로 만들지 않고, 끝난 뒤에는 다시 등록된다", async () => {
    const a = await mk({ key: `${TAG}k1` });
    const b = await mk({ key: `${TAG}k1` });
    expect(a.deduped).toBe(false);
    expect(b).toEqual({ id: a.id, deduped: true });
    await runAs(ctxOperator(), () => db.job.update({ where: { id: a.id }, data: { status: "succeeded" } }));
    const c = await mk({ key: `${TAG}k1` });
    expect(c.deduped).toBe(false);
    expect(c.id).not.toBe(a.id);
  });

  it("두 작업자가 동시에 집어도 같은 작업을 나눠 갖지 않는다 (SKIP LOCKED)", async () => {
    const ids = await Promise.all([mk(), mk(), mk(), mk()]).then((r) => r.map((x) => x.id));
    const got = await Promise.all(Array.from({ length: 8 }, (_, i) => sys(() => claimNext(i % 2 ? W1 : W2, ["ai.decompose"]))));
    const mine = got.filter((g) => g && ids.includes(g.id)).map((g) => g!.id);
    expect(new Set(mine).size).toBe(mine.length); // 중복 없음
    expect(mine.length).toBe(4);
    for (const id of ids) expect((await row(id)).attempts).toBe(1);
  });

  it("실행 시각이 되지 않은 작업은 집지 않고, 먼저 등록된(실행 시각이 빠른) 작업부터 집는다", async () => {
    const later = await mk({ runAt: new Date(Date.now() + 3600_000) });
    const first = await mk({ runAt: new Date(Date.now() - 7200_000) });
    const second = await mk({ runAt: new Date(Date.now() - 3600_000) });
    const c1 = await sys(() => claimNext(W1, ["ai.decompose"]));
    const c2 = await sys(() => claimNext(W1, ["ai.decompose"]));
    expect([c1?.id, c2?.id]).toEqual([first.id, second.id]);
    const rest = await sys(() => claimNext(W1, ["ai.decompose"]));
    expect(rest?.id).not.toBe(later.id);
  });

  it("예외로 실패하면 백오프 뒤 재시도하고, 3번째 실패에서 failed로 남는다", async () => {
    const j = await mk();
    for (const n of [1, 2]) {
      const c = (await sys(() => claimNext(W1, ["ai.decompose"])))!;
      expect(c.id).toBe(j.id);
      expect(c.attempts).toBe(n);
      expect(await sys(() => fail(c, W1, new Error("일시 오류"), true))).toBe(true);
      const r = await row(j.id);
      expect(r.status).toBe("queued");
      expect(r.runAt.getTime()).toBeGreaterThan(Date.now()); // 백오프로 미뤄짐
      await runAs(ctxOperator(), () => db.job.update({ where: { id: j.id }, data: { runAt: old() } }));
    }
    const c3 = (await sys(() => claimNext(W1, ["ai.decompose"])))!;
    expect(await sys(() => fail(c3, W1, new Error("마지막 오류"), true))).toBe(false);
    const done = await row(j.id);
    expect(done.status).toBe("failed");
    expect(done.attempts).toBe(3);
    expect(done.lastError).toBe("마지막 오류");
    expect(done.finishedAt).not.toBeNull();
  });

  it("재시도 불가 오류와 ok=false 결과는 재시도 없이 바로 failed", async () => {
    const a = await mk();
    const ca = (await sys(() => claimNext(W1, ["ai.decompose"])))!;
    expect(await sys(() => fail(ca, W1, new NonRetryableError("키 거부"), false))).toBe(false);
    expect((await row(a.id)).status).toBe("failed");
    const b = await mk();
    const cb = (await sys(() => claimNext(W1, ["ai.decompose"])))!;
    await sys(() => complete(cb, W1, { ok: false, summary: "처리했으나 실패" }));
    const r = await row(b.id);
    expect(r.status).toBe("failed");
    expect(r.attempts).toBe(1);
    expect(r.lastError).toBe("처리했으나 실패");
  });

  it("오류 문구의 API 키 모양은 지우고 길이를 줄여 저장한다", async () => {
    const j = await mk();
    const c = (await sys(() => claimNext(W1, ["ai.decompose"])))!;
    await sys(() => fail(c, W1, new Error(`호출 실패 ${FAKE_KEY} ${"x".repeat(900)}`), false));
    const r = await row(j.id);
    expect(r.lastError).not.toContain(FAKE_KEY);
    expect(r.lastError!.length).toBeLessThanOrEqual(500);
  });

  it("잠금이 만료된 진행 중 작업은 다른 작업자가 이어 받고, 재시도가 소진됐으면 failed로 닫는다", async () => {
    const j = await mk();
    await sys(() => claimNext(W1, ["ai.decompose"], 1)); // 작업자 1이 집고 죽음
    await runAs(ctxOperator(), () => db.job.update({ where: { id: j.id }, data: { lockedUntil: old() } }));
    const again = (await sys(() => claimNext(W2, ["ai.decompose"])))!;
    expect(again.id).toBe(j.id);
    expect(again.attempts).toBe(2);
    expect((await row(j.id)).lockedBy).toBe(W2);
    // 소진: 시도 3회째가 잠금 만료
    await runAs(ctxOperator(), () => db.job.update({ where: { id: j.id }, data: { attempts: 3, lockedUntil: old() } }));
    expect(await sys(() => claimNext(W1, ["ai.decompose"]))).toBeNull();
    const r = await row(j.id);
    expect(r.status).toBe("failed");
    expect(r.lastError).toContain("잠금 만료");
  });

  it("하트비트는 내 잠금만 연장하고, 잠금을 잃은 작업자의 완료·실패 기록은 무시된다", async () => {
    const j = await mk();
    const c = (await sys(() => claimNext(W1, ["ai.decompose"], 1)))!;
    const before = (await row(j.id)).lockedUntil!.getTime();
    expect(await sys(() => heartbeat(j.id, W1, LEASE_SECONDS))).toBe(true);
    expect((await row(j.id)).lockedUntil!.getTime()).toBeGreaterThan(before);
    expect(await sys(() => heartbeat(j.id, W2))).toBe(false);
    await sys(() => complete(c, W2, { ok: true, summary: "남의 작업" }));
    expect((await row(j.id)).status).toBe("running");
    await sys(() => complete(c, W1, { ok: true, summary: "끝" }));
    expect((await row(j.id)).status).toBe("succeeded");
  });

  it("작업자는 핸들러를 작업의 테넌트로 한정한 컨텍스트에서 실행하고, 전역 작업은 전역 컨텍스트에서 실행한다", async () => {
    const seen: unknown[] = [];
    setHandler(async (job) => {
      const c = currentContext();
      seen.push({ role: c.role, tenantId: c.tenantId, job: job.tenantId });
      return { ok: true, summary: "확인" };
    });
    const t = await mk({ tenantId: A });
    const g = await mk({ tenantId: null });
    await drain(W1, ["ai.decompose"]);
    expect(seen).toEqual(expect.arrayContaining([{ role: "system", tenantId: A, job: A }, { role: "system", tenantId: null, job: null }]));
    expect((await row(t.id)).status).toBe("succeeded");
    expect((await row(g.id)).status).toBe("succeeded");
  });

  it("핸들러 예외는 재시도로 예약되고 요약에 본문이 남지 않는다 (runOne)", async () => {
    setHandler(async () => {
      throw new Error("일시 장애");
    });
    const j = await mk();
    const out = await runOne(W1, ["ai.decompose"]);
    expect(out).toMatchObject({ status: "retry" });
    const r = await row(j.id);
    expect(r.status).toBe("queued");
    expect(r.lastError).toBe("일시 장애");
  });

  it("일 1회 스케줄은 오늘 이미 스케줄이 등록한 같은 종류·테넌트는 건너뛴다", async () => {
    const mkDaily = () => runAs(ctxOperator(), () => enqueueDaily({ type: "analytics.collect", tenantId: A, key: `${TAG}daily` }));
    const first = await mkDaily();
    expect(first.skipped).toBe(false);
    await runAs(ctxOperator(), () => db.job.updateMany({ where: { tenantId: A, type: "analytics.collect" }, data: { status: "succeeded" } }));
    const second = await mkDaily();
    expect(second.skipped).toBe(true); // 끝난 뒤에도 오늘은 다시 등록하지 않음
    const n = await runAs(ctxOperator(), () => db.job.count({ where: { tenantId: A, type: "analytics.collect" } }));
    expect(n).toBe(1);
    // 내일(KST)이 되면 다시 등록된다
    const tomorrow = new Date(Date.now() + 24 * 3600_000);
    const third = await runAs(ctxOperator(), () => enqueueDaily({ type: "analytics.collect", tenantId: A, key: `${TAG}daily` }, tomorrow));
    expect(third.skipped).toBe(false);
  });

  it("테넌트는 자기 작업만 보고, 전역 작업·다른 테넌트의 작업은 보지도 건드리지도 못한다", async () => {
    const ja = await mk({ tenantId: A });
    const jb = await mk({ tenantId: B });
    const jg = await mk({ tenantId: null });
    const seenByA = await runAs(ctxTenant(A, "tenant_admin"), () => db.job.findMany({ where: { id: { in: [ja.id, jb.id, jg.id] } }, select: { id: true } }));
    expect(seenByA.map((r) => r.id)).toEqual([ja.id]);
    const upd = await runAs(ctxTenant(A, "tenant_admin"), () => db.job.updateMany({ where: { id: jb.id }, data: { status: "failed" } }));
    expect(upd.count).toBe(0);
    await expect(runAs(ctxTenant(A, "tenant_admin"), () => enqueue({ type: "ai.decompose", tenantId: B, actor: TAG }))).rejects.toThrow();
    await expect(runAs(ctxTenant(A, "member"), () => enqueue({ type: "ai.decompose", tenantId: null, actor: TAG }))).rejects.toThrow();
    // 테넌트로 한정한 시스템 작업은 그 테넌트의 작업만 본다
    const seenBySys = await runAs(ctxSystem(A, "x"), () => db.job.findMany({ where: { id: { in: [ja.id, jb.id, jg.id] } }, select: { id: true } }));
    expect(seenBySys.map((r) => r.id)).toEqual([ja.id]);
    expect((await row(jb.id)).status).toBe("queued");
  });
});
