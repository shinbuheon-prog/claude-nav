import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createAlert, dispatchPending } from "../src/lib/alerts";
import { createDailySummary } from "../src/lib/alerts/daily";
import { __setNotifier, type Notifier } from "../src/lib/alerts/notifiers";
import { analyticsSecretName } from "../src/lib/analytics/keys";
import { enqueue } from "../src/lib/jobs/queue";
import { drain, runOne } from "../src/lib/jobs/worker";
import { __setLogSink } from "../src/lib/log";
import { approveDeletion, cancelOffboarding, confirmExport, addDays, kstToday, startOffboarding } from "../src/lib/offboarding/flow";
import { purgeExpired } from "../src/lib/retention/purge";
import { __setSecrets, memorySecrets } from "../src/lib/secrets";
import { __setStore, assetKey } from "../src/lib/storage";
import { memoryStore } from "../src/lib/storage/memory";
import { __setTestContext, closeDb, ctxOperator, ctxSystem, ctxTenant, db, runAs } from "../src/lib/tenancy";
import { GET as healthzGET } from "../src/app/healthz/route";
import { GET as readyzGET } from "../src/app/readyz/route";

/**
 * 운영 기능 통합 테스트 (B6): 알림 발신함, 일일 요약, 보존 소거, 오프보딩(내보내기·승인·삭제·증빙), 헬스체크, 작업 로그.
 * 실제 DB·앱 역할(RLS 비우회). 저장소·비밀·알림은 메모리 어댑터. 시험이 만든 행만 이름·키 접두사로 구분해 지운다.
 *   npm run test:db
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__ops_test__";
const W = "ops-test-worker";
const T0 = new Date(Date.now() - 2000);
const sys = <T>(fn: () => Promise<T>) => runAs(ctxSystem(null, "test"), fn);
const op = <T>(fn: () => Promise<T>) => runAs(ctxOperator(), fn);

describe.skipIf(!enabled)("운영 기능: 실제 DB", () => {
  const store = memoryStore();
  const secrets = memorySecrets();
  const sent: { subject: string; body: string; severity: string }[] = [];
  let failNext = 0;
  const notifier: Notifier = {
    name: "log",
    async send(m) {
      if (failNext > 0) {
        failNext--;
        throw new Error("전달 실패(시험)");
      }
      sent.push({ subject: m.subject, body: m.body, severity: m.severity });
    },
  };

  async function cleanup() {
    await op(async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      // 삭제 시험이 남긴 요청·증빙(테넌트 없음)과 오프보딩 이벤트
      const refs = await db.dataExport.findMany({ where: { OR: [{ tenantRef: { in: ids } }, { requestedBy: TAG }] }, select: { tenantRef: true } });
      const all = [...new Set([...ids, ...refs.map((r) => r.tenantRef)])];
      await db.auditEvent.deleteMany({ where: { OR: [{ targetId: { in: all } }, { action: TAG }, { tenantId: { in: ids } }, { action: { startsWith: "tenant." }, diff: { path: ["by"], equals: TAG } }] } });
      await db.dataExport.deleteMany({ where: { OR: [{ tenantRef: { in: all } }, { requestedBy: TAG }] } });
      await db.job.deleteMany({ where: { OR: [{ tenantId: { in: ids } }, { createdBy: TAG }, { type: { in: ["alerts.dispatch", "tenant.delete", "retention.purge"] }, createdAt: { gte: T0 } }] } });
      await db.alert.deleteMany({ where: { OR: [{ dedupeKey: { startsWith: TAG } }, { dedupeKey: { startsWith: "daily_summary:2030-" } }, { createdAt: { gte: T0 } }] } });
      await db.inquiry.deleteMany({ where: { OR: [{ question: { startsWith: TAG } }, { tenantId: { in: ids } }] } });
      for (const m of ["qaCandidate", "content", "asset", "user", "usageUpload", "analyticsDailySummary", "aiUsageDaily", "tenantEntitlement", "analyticsKey", "subscription"] as const) {
        await (db[m] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }).deleteMany({ where: { tenantId: { in: ids } } });
      }
      await db.tenant.deleteMany({ where: { id: { in: ids } } });
      for (const id of all) await secrets.delete(analyticsSecretName(id));
    });
  }
  const mkTenant = (n: string, extra: Record<string, unknown> = {}) => op(async () => (await db.tenant.create({ data: { name: `${TAG}${n}`, planTier: "growth", seatCount: 5, ...extra } })).id);
  /** 삭제 시험용: 테넌트에 여러 종류의 데이터와 저장소·비밀을 채운다. */
  async function fill(tid: string) {
    await op(async () => {
      await db.user.create({ data: { tenantId: tid, cognitoSub: `${TAG}${tid}`, email: `${TAG}@x.test`, role: "member" } });
      await db.inquiry.create({ data: { tenantId: tid, question: `${TAG} 질문`, status: "answered", answerMd: "답" } });
      await db.content.create({ data: { tenantId: tid, type: "faq", title: `${TAG} FAQ`, bodyMd: "본문" } });
      const a = await db.asset.create({ data: { tenantId: tid, s3Key: "", filename: `${TAG}.md`, kind: "md", status: "parsed" } });
      const key = assetKey(tid, a.id, `${TAG}.md`);
      await store.put(key, Buffer.from("# 원본"));
      await db.asset.update({ where: { id: a.id }, data: { s3Key: key } });
      await db.assetPage.create({ data: { assetId: a.id, pageNo: 1, text: "페이지" } });
      await db.qaCandidate.create({ data: { assetId: a.id, tenantId: tid, pageNo: 1, question: `${TAG}q`, answer: "a" } });
      await db.analyticsDailySummary.create({ data: { tenantId: tid, day: new Date("2026-10-01T00:00:00Z"), dau: 1, wau: 1, mau: 1 } });
      await db.aiUsageDaily.create({ data: { tenantId: tid, day: new Date("2026-10-01T00:00:00Z"), model: "m", purpose: "answer", source: "fake", calls: 1 } });
      await db.tenantEntitlement.create({ data: { tenantId: tid, key: "ai.monthly_limit_micro_usd", valueInt: 1 } });
      await db.auditEvent.create({ data: { tenantId: tid, action: TAG, targetType: "t" } });
    });
    await secrets.put(analyticsSecretName(tid), `${TAG}-secret-value-123456`);
  }
  const counts = (tid: string) =>
    op(async () => ({
      users: await db.user.count({ where: { tenantId: tid } }),
      inquiries: await db.inquiry.count({ where: { tenantId: tid } }),
      contents: await db.content.count({ where: { tenantId: tid } }),
      assets: await db.asset.count({ where: { tenantId: tid } }),
      pages: await db.assetPage.count({ where: { asset: { tenantId: tid } } }),
      candidates: await db.qaCandidate.count({ where: { tenantId: tid } }),
      summaries: await db.analyticsDailySummary.count({ where: { tenantId: tid } }),
      aiUsage: await db.aiUsageDaily.count({ where: { tenantId: tid } }),
      entitlements: await db.tenantEntitlement.count({ where: { tenantId: tid } }),
      audit: await db.auditEvent.count({ where: { tenantId: tid } }),
      tenant: await db.tenant.count({ where: { id: tid } }),
    }));

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    __setStore(store);
    __setSecrets(secrets);
    __setNotifier(notifier);
    await cleanup();
  });
  afterEach(async () => {
    sent.length = 0;
    failNext = 0;
    await cleanup();
  });
  afterAll(async () => {
    await cleanup();
    __setStore(null);
    __setSecrets(null);
    __setNotifier(null);
    __setLogSink(null);
    __setTestContext(null);
    await closeDb();
  });

  // ───────── 알림 ─────────
  it("알림은 같은 dedupe 키로 한 번만 만들어지고, 전달 작업이 한 번만 등록된다", async () => {
    const mk = () => sys(() => createAlert({ kind: "k", severity: "P3", dedupeKey: `${TAG}a`, subject: "제목", body: "본문" }));
    expect(await mk()).toEqual({ created: true });
    expect(await mk()).toEqual({ created: false });
    expect(await op(() => db.alert.count({ where: { dedupeKey: `${TAG}a` } }))).toBe(1);
    expect(await op(() => db.job.count({ where: { type: "alerts.dispatch", status: "queued", createdAt: { gte: T0 } } }))).toBe(1);
  });

  it("전달: 보낸 알림은 표시되고 다시 보내지 않으며, 실패하면 시도 횟수·오류가 남고 다음에 이어서 보낸다", async () => {
    await sys(() => createAlert({ kind: "k", severity: "P1", dedupeKey: `${TAG}b1`, subject: "[P1] 첫째", body: "본문1" }));
    await sys(() => createAlert({ kind: "k", severity: "P3", dedupeKey: `${TAG}b2`, subject: "둘째", body: "본문2" }));
    failNext = 1; // 첫 전달 실패
    await expect(sys(() => dispatchPending())).rejects.toThrow("보내지 못했습니다");
    const afterFail = await op(() => db.alert.findMany({ where: { dedupeKey: { startsWith: `${TAG}b` } }, orderBy: { dedupeKey: "asc" } }));
    expect(afterFail[0]).toMatchObject({ sentAt: null, attempts: 1, lastError: "전달 실패(시험)" });
    expect(afterFail[1].sentAt).not.toBeNull(); // 실패한 것 때문에 나머지가 막히지 않는다
    expect(sent.map((s) => s.subject)).toEqual(["둘째"]);
    expect(await sys(() => dispatchPending())).toEqual({ sent: 1, failed: 0 }); // 실패했던 것만 다시
    expect(sent.map((s) => s.subject)).toEqual(["둘째", "[P1] 첫째"]);
    expect(await sys(() => dispatchPending())).toEqual({ sent: 0, failed: 0 });
  });

  it("전달 작업(alerts.dispatch)이 큐에서 발신함을 비운다", async () => {
    await sys(() => createAlert({ kind: "k", severity: "P3", dedupeKey: `${TAG}c`, subject: "작업으로 전달", body: "b" }));
    const out = await runOne(W, ["alerts.dispatch"]);
    expect(out).toMatchObject({ status: "succeeded" });
    expect(sent.some((s) => s.subject === "작업으로 전달")).toBe(true);
  });

  it("알림 발신함은 운영자·시스템만 다룬다 (분류 E): 고객 역할은 읽지도 쓰지도 못한다", async () => {
    await sys(() => createAlert({ kind: "k", severity: "P3", dedupeKey: `${TAG}d`, subject: "비공개", body: "b" }));
    const T = await mkTenant("E");
    expect(await runAs(ctxTenant(T, "tenant_admin"), () => db.alert.count())).toBe(0);
    await expect(runAs(ctxTenant(T, "tenant_admin"), () => createAlert({ kind: "k", severity: "P3", dedupeKey: `${TAG}e`, subject: "s", body: "b" }))).rejects.toThrow();
  });

  it("일일 요약은 하루 한 번 만들어지고 건수만 담는다", async () => {
    const day = new Date("2030-01-05T03:00:00Z");
    const a = await sys(() => createDailySummary(day));
    expect(a.created).toBe(true);
    expect((await sys(() => createDailySummary(day))).created).toBe(false);
    const row = await op(() => db.alert.findUniqueOrThrow({ where: { dedupeKey: "daily_summary:2030-01-05" } }));
    expect(row).toMatchObject({ kind: "daily_summary", severity: "P3" });
    expect(row.subject).toContain("2030-01-05");
    expect(row.body).toContain("작업 실패(최근 24시간)");
    expect(row.body).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/);
    expect((await sys(() => createDailySummary(new Date("2030-01-06T03:00:00Z")))).created).toBe(true); // 다음 날은 새로
  });

  // ───────── 보존 ─────────
  it("보존 소거: 만료된 문의·감사·작업·알림을 지우고 새 것·다른 테넌트의 것은 둔다. 미리보기는 지우지 않는다", async () => {
    const now = new Date();
    const mAgo = (n: number) => { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - n); return d; };
    const R = await mkTenant("R", { retentionMonths: 1 }); // 보존 1개월
    const S = await mkTenant("S"); // 기본 13개월
    await op(async () => {
      await db.inquiry.createMany({ data: [
        { tenantId: R, question: `${TAG} 오래됨R`, status: "answered", createdAt: mAgo(2) },
        { tenantId: R, question: `${TAG} 최근R`, status: "answered", createdAt: now },
        { tenantId: S, question: `${TAG} 두달S`, status: "answered", createdAt: mAgo(2) }, // S는 13개월이라 남는다
        { tenantId: S, question: `${TAG} 오래됨S`, status: "answered", createdAt: mAgo(14) },
        { tenantId: null, question: `${TAG} 오래됨공용`, status: "answered", createdAt: mAgo(14) },
      ] });
      await db.auditEvent.createMany({ data: [{ action: TAG, targetType: "t", targetId: "old", at: mAgo(40) }, { action: TAG, targetType: "t", targetId: "new", at: mAgo(2) }] });
      await db.job.createMany({ data: [
        { type: "docs.check", status: "succeeded", createdBy: TAG, finishedAt: new Date(now.getTime() - 100 * 86400_000) },
        { type: "docs.check", status: "succeeded", createdBy: TAG, finishedAt: now },
        { type: "docs.check", status: "queued", createdBy: TAG }, // 진행 중인 것은 건드리지 않는다
      ] });
      await db.alert.createMany({ data: [{ kind: "k", severity: "P3", dedupeKey: `${TAG}old`, subject: "s", body: "b", sentAt: mAgo(13), createdAt: mAgo(13) }, { kind: "k", severity: "P3", dedupeKey: `${TAG}unsent`, subject: "s", body: "b", createdAt: mAgo(13) }] });
    });
    const q = (w: object) => op(() => db.inquiry.count({ where: { question: { startsWith: TAG }, ...w } }));
    const dry = await sys(() => purgeExpired(now, { dryRun: true }));
    expect(dry.inquiries).toBeGreaterThanOrEqual(3);
    expect(await q({})).toBe(5); // 미리보기는 지우지 않는다
    const real = await sys(() => purgeExpired(now));
    expect(real.inquiries).toBeGreaterThanOrEqual(3);
    expect(real.auditEvents).toBeGreaterThanOrEqual(1);
    expect(real.jobs).toBeGreaterThanOrEqual(1);
    expect(real.alerts).toBeGreaterThanOrEqual(1);
    const left = (await op(() => db.inquiry.findMany({ where: { question: { startsWith: TAG } }, select: { question: true } }))).map((r) => r.question.replace(`${TAG} `, "")).sort();
    expect(left).toEqual(["두달S", "최근R"]);
    expect(await op(() => db.auditEvent.findMany({ where: { action: TAG }, select: { targetId: true } }))).toEqual([{ targetId: "new" }]);
    expect(await op(() => db.job.count({ where: { createdBy: TAG, type: "docs.check" } }))).toBe(2); // 최근 완료 1 + 대기 1
    expect(await op(() => db.alert.findMany({ where: { dedupeKey: { startsWith: `${TAG}` } }, select: { dedupeKey: true } }))).toEqual([{ dedupeKey: `${TAG}unsent` }]); // 안 보낸 알림은 남는다
    const ev = await op(() => db.auditEvent.findFirstOrThrow({ where: { action: "retention.purge", at: { gte: T0 } } }));
    expect(ev.tenantId).toBeNull();
    expect(JSON.stringify(ev.diff)).not.toContain(TAG); // 건수만, 내용 없음
    await op(() => db.auditEvent.deleteMany({ where: { action: "retention.purge", at: { gte: T0 } } }));
  });

  // ───────── 오프보딩 ─────────
  it("오프보딩 전 과정: 통보 → 내보내기 → 수령 확인 → 승인(사람) → 삭제 → 증빙. 다른 테넌트는 그대로", async () => {
    const A = await mkTenant("A");
    const B = await mkTenant("B");
    await fill(A);
    await fill(B);
    const bBefore = await counts(B);
    const bKeysBefore = await store.list(`tenants/${B}/`);
    expect((await counts(A)).inquiries).toBe(1);

    // 통보: 테넌트는 읽기 전용, 내보내기·삭제 요청이 만들어진다
    const notice = addDays(kstToday(), -40); // 유예(30일)가 이미 지난 통보일
    expect(await op(() => startOffboarding(A, notice, TAG))).toMatchObject({ ok: true });
    expect(await op(() => startOffboarding(A, notice, TAG))).toMatchObject({ ok: false, message: expect.stringContaining("이미 진행 중") });
    expect(await op(() => db.tenant.findUniqueOrThrow({ where: { id: A } }))).toMatchObject({ status: "readonly" });
    const reqs = await op(() => db.dataExport.findMany({ where: { tenantRef: A } }));
    const exp = reqs.find((r) => r.kind === "export")!;
    const del = reqs.find((r) => r.kind === "delete")!;
    expect(del.notBefore!.toISOString().slice(0, 10)).toBe(addDays(notice, 30));

    // 내보내기가 준비되기 전에는 승인할 수 없다
    expect(await op(() => approveDeletion(del.id, TAG))).toMatchObject({ ok: false, message: expect.stringContaining("내보내기가 준비되지") });

    // 내보내기 작업
    expect(await runOne(W, ["tenant.export"])).toMatchObject({ status: "succeeded" });
    const ready = await op(() => db.dataExport.findUniqueOrThrow({ where: { id: exp.id } }));
    expect(ready.status).toBe("ready");
    const manifest = ready.manifest as { files: { name: string; rows: number; sha256: string }[]; originals: { count: number } };
    const inquiryFile = manifest.files.find((f) => f.name === "inquiries.json")!;
    expect(inquiryFile.rows).toBe(1);
    expect(manifest.files.some((f) => f.name === "inquiries.csv")).toBe(true);
    expect(manifest.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
    expect(manifest.originals.count).toBe(1);
    const keys = await store.list(ready.storagePrefix!);
    expect(keys.some((k) => k.endsWith("/manifest.json"))).toBe(true);
    expect(keys.some((k) => k.includes("/files/"))).toBe(true);
    expect((await store.get(`${ready.storagePrefix}inquiries.json`)).toString("utf8")).toContain("질문");

    // 수령 확인 전에는 승인할 수 없다
    expect(await op(() => approveDeletion(del.id, TAG))).toMatchObject({ ok: false, message: expect.stringContaining("수령 확인") });
    expect(await op(() => confirmExport(exp.id, TAG))).toMatchObject({ ok: true });

    // 사람이 아닌 역할은 승인할 수 없다 (DB 트리거, P2)
    const forged = { status: "approved", approvedBy: "x", approvedAt: new Date() };
    await expect(sys(() => db.dataExport.update({ where: { id: del.id }, data: forged }))).rejects.toThrow();
    await expect(runAs(ctxTenant(A, "tenant_admin"), () => db.dataExport.update({ where: { id: del.id }, data: forged }))).rejects.toThrow();
    expect((await op(() => db.dataExport.findUniqueOrThrow({ where: { id: del.id } }))).status).toBe("requested");
    // 승인 기록 없이 실행 상태로 바꾸는 것도 막힌다
    await expect(op(() => db.dataExport.update({ where: { id: del.id }, data: { status: "running" } }))).rejects.toThrow();

    // 사람(운영자)이 승인하면 삭제 작업이 등록된다
    expect(await op(() => approveDeletion(del.id, TAG))).toMatchObject({ ok: true });
    expect(await op(() => approveDeletion(del.id, TAG))).toMatchObject({ ok: false }); // 두 번 승인 불가
    const done = await drain(W, ["tenant.delete"]);
    expect(done.filter((d) => d.job.payload.requestId === del.id)).toHaveLength(1);
    expect(done.find((d) => d.job.payload.requestId === del.id)).toMatchObject({ status: "succeeded" });

    // A의 모든 것이 사라졌다
    expect(await counts(A)).toEqual({ users: 0, inquiries: 0, contents: 0, assets: 0, pages: 0, candidates: 0, summaries: 0, aiUsage: 0, entitlements: 0, audit: 0, tenant: 0 });
    expect(await store.list(`tenants/${A}/`)).toEqual([]); // 원본과 내보내기 파일까지
    expect(await secrets.get(analyticsSecretName(A))).toBeNull();
    // 증빙: 요청 행과 테넌트 없는 감사 이벤트가 남는다 (개인정보 없음)
    const doneReq = await op(() => db.dataExport.findUniqueOrThrow({ where: { id: del.id } }));
    expect(doneReq).toMatchObject({ status: "completed", tenantId: null, tenantRef: A });
    expect(doneReq.completedAt).not.toBeNull();
    expect(doneReq.evidence).toMatchObject({ inquiries: 1, users: 1, assets: 1, tenant: 1, secretDeleted: true });
    expect(JSON.stringify(doneReq.evidence)).not.toContain(TAG);
    const evt = await op(() => db.auditEvent.findFirstOrThrow({ where: { action: "tenant.deleted", targetId: A } }));
    expect(evt.tenantId).toBeNull();
    // B는 그대로
    expect(await counts(B)).toEqual(bBefore);
    expect(await store.list(`tenants/${B}/`)).toEqual(bKeysBefore);
    expect(await secrets.get(analyticsSecretName(B))).not.toBeNull();
  });

  it("유예 기간 안에는 승인할 수 없고, 취소하면 테넌트가 다시 활성화된다", async () => {
    const A = await mkTenant("G");
    await op(() => startOffboarding(A, kstToday(), TAG)); // 오늘 통보 → 30일 뒤부터
    await runOne(W, ["tenant.export"]);
    const reqs = await op(() => db.dataExport.findMany({ where: { tenantRef: A } }));
    await op(() => confirmExport(reqs.find((r) => r.kind === "export")!.id, TAG));
    expect(await op(() => approveDeletion(reqs.find((r) => r.kind === "delete")!.id, TAG))).toMatchObject({ ok: false, message: expect.stringContaining("유예 기간") });
    expect(await op(() => cancelOffboarding(A, TAG))).toMatchObject({ ok: true });
    expect((await op(() => db.tenant.findUniqueOrThrow({ where: { id: A } }))).status).toBe("active");
    expect((await op(() => db.dataExport.findMany({ where: { tenantRef: A } }))).every((r) => r.status === "cancelled")).toBe(true);
    expect(await op(() => cancelOffboarding(A, TAG))).toMatchObject({ ok: false });
  });

  it("삭제 작업은 승인 없이 직접 등록해도 실행되지 않는다 (작업자가 승인·유예를 다시 확인)", async () => {
    const A = await mkTenant("H");
    await fill(A);
    await op(() => startOffboarding(A, addDays(kstToday(), -40), TAG));
    const del = (await op(() => db.dataExport.findMany({ where: { tenantRef: A, kind: "delete" } })))[0];
    await op(() => enqueue({ type: "tenant.delete", payload: { requestId: del.id }, key: `tenant.delete:${del.id}`, actor: TAG })); // 승인 없이 등록
    const out = await runOne(W, ["tenant.delete"]);
    expect(out).toMatchObject({ status: "failed", summary: expect.stringContaining("승인되지 않은") });
    expect((await counts(A)).tenant).toBe(1);
    expect((await counts(A)).inquiries).toBe(1);
  });

  // ───────── 헬스체크·로그 ─────────
  it("/healthz·/readyz: 공개 응답에는 검사 이름과 통과 여부만 있다", async () => {
    const h = await healthzGET();
    expect(h.status).toBe(200);
    expect(await h.json()).toEqual({ status: "ok" });
    const r = await readyzGET();
    const body = (await r.json()) as { status: string; checks: Record<string, boolean> };
    expect(r.status).toBe(200);
    expect(body.status).toBe("ready");
    expect(Object.keys(body.checks).sort()).toEqual(["ai", "alerts", "auth", "db", "queue", "secrets", "storage"]);
    expect(Object.values(body.checks).every((v) => typeof v === "boolean")).toBe(true);
    expect(h.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(body)).not.toMatch(/postgres|password|secret_|tenant/i);
  });

  it("작업 로그에는 작업 id·종류·결과만 있고 payload는 없다", async () => {
    const lines: Record<string, unknown>[] = [];
    __setLogSink((l) => lines.push(JSON.parse(l)));
    const q = await op(() => enqueue({ type: "retention.purge", payload: { dryRun: true }, key: `${TAG}log`, actor: TAG }));
    const out = await runOne(W, ["retention.purge"]);
    __setLogSink(null);
    expect(out).toMatchObject({ status: "succeeded" });
    const start = lines.find((l) => l.event === "job.start")!;
    const end = lines.find((l) => l.event === "job.done")!;
    expect(start).toMatchObject({ jobType: "retention.purge", jobId: q.id, attempt: 1 });
    expect(end).toMatchObject({ jobType: "retention.purge", jobId: q.id, ok: true });
    expect(JSON.stringify(lines)).not.toContain("dryRun");
  });
});
