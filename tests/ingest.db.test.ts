import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { registerUpload, uploadMaxBytes } from "../src/lib/ingest/ingest";
import { drain, runOne } from "../src/lib/jobs/worker";
import { __setStore, assetKey } from "../src/lib/storage";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";
import { memoryStore as mk } from "../src/lib/storage/memory";

/**
 * 업로드 → 저장소 → 파싱 작업 통합 테스트 (B5). 메모리 저장소와 실제 DB·앱 역할(RLS 비우회)·실제 파이썬 파서(md)로 통과시킨다.
 *   npm run test:db   (파일 이름 접두사·테넌트 이름 접두사로 만든 행을 직접 지운다)
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__ingest_test__";
const W = "ingest-test-worker";
const MD = Buffer.from("# 제목\n\n첫 문단입니다. 관리자는 조직 단위로 기능을 켤 수 있습니다.\n\n## 둘째\n\n둘째 문단입니다.\n", "utf8");

describe.skipIf(!enabled)("업로드·파싱 작업: 실제 DB", () => {
  let T = "";
  const store = mk();

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const assets = await db.asset.findMany({ where: { OR: [{ filename: { startsWith: TAG } }, { tenantId: { in: ts.map((t) => t.id) } }] }, select: { id: true } });
      const ids = assets.map((a) => a.id);
      await db.job.deleteMany({ where: { OR: [{ jobKey: { in: ids.map((i) => `ingest.parse:${i}`) } }, { tenantId: { in: ts.map((t) => t.id) } }] } });
      await db.asset.deleteMany({ where: { id: { in: ids } } }); // asset_pages cascade
      await db.tenant.deleteMany({ where: { id: { in: ts.map((t) => t.id) } } });
    });
  }

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    __setStore(store);
    await cleanup();
    T = await runAs(ctxOperator(), async () => (await db.tenant.create({ data: { name: `${TAG}T`, planTier: "growth", seatCount: 1 } })).id);
  });
  afterEach(async () => {
    await cleanup();
    T = await runAs(ctxOperator(), async () => (await db.tenant.create({ data: { name: `${TAG}T`, planTier: "growth", seatCount: 1 } })).id);
  });
  afterAll(async () => {
    await cleanup();
    __setStore(null);
    __setTestContext(null);
    await closeDb();
  });

  const upload = (name: string, bytes: Buffer, who: "op" | "tenant" = "op") =>
    runAs(who === "op" ? ctxOperator() : ctxTenant(T, "tenant_admin"), () => registerUpload(name, bytes));
  const asset = (id: string) => runAs(ctxOperator(), () => db.asset.findUniqueOrThrow({ where: { id }, include: { pages: true } }));
  // 시험 작업만 처리하도록, 다른 작업(진짜 데이터)이 끼지 않게 ingest.parse만 집는다
  const parseOnce = () => runOne(W, ["ingest.parse"]);

  it("업로드는 저장소에 올리고 asset(uploaded)과 파싱 작업을 만들 뿐, 파싱하지 않는다 (테넌트 접두사 키)", async () => {
    const r = await upload(`${TAG}_a.md`, MD, "tenant");
    const a = await asset(r.assetId);
    expect(a).toMatchObject({ status: "uploaded", kind: "md", tenantId: T });
    expect(a.s3Key).toBe(assetKey(T, r.assetId, `${TAG}_a.md`));
    expect(a.pages).toHaveLength(0);
    expect(await store.exists(a.s3Key)).toBe(true);
    const job = await runAs(ctxOperator(), () => db.job.findUniqueOrThrow({ where: { id: r.jobId } }));
    expect(job).toMatchObject({ type: "ingest.parse", status: "queued", tenantId: T });
    expect(job.payload).toEqual({ assetId: r.assetId }); // id만 — 파일 이름·내용은 payload에 없다
  });

  it("작업자가 저장소에서 읽어 페이지로 파싱하고, 다시 실행해도 그대로다 (멱등)", async () => {
    const r = await upload(`${TAG}_b.md`, MD, "tenant");
    const out = await parseOnce();
    expect(out).toMatchObject({ status: "succeeded" });
    expect(out!.job.id).toBe(r.jobId);
    const a = await asset(r.assetId);
    expect(a.status).toBe("parsed");
    expect(a.pageCount).toBeGreaterThan(0);
    expect(a.pages.length).toBe(a.pageCount);
    expect(a.pages.map((p) => p.text).join("\n")).toContain("조직 단위로 기능을 켤 수 있습니다");
    // 같은 작업을 강제로 다시 큐에 넣어도 중복 페이지가 생기지 않는다
    await runAs(ctxOperator(), () => db.job.update({ where: { id: r.jobId }, data: { status: "queued", attempts: 0, runAt: new Date(Date.now() - 1000) } }));
    expect(await parseOnce()).toMatchObject({ status: "succeeded", summary: "이미 파싱된 파일입니다." });
    expect((await asset(r.assetId)).pages).toHaveLength(a.pages.length);
  });

  it("운영자가 올린 파일은 공용(shared) 키·테넌트 없음으로 처리된다", async () => {
    const r = await upload(`${TAG}_c.md`, MD);
    const a = await asset(r.assetId);
    expect(a.tenantId).toBeNull();
    expect(a.s3Key.startsWith("tenants/shared/")).toBe(true);
    expect(await parseOnce()).toMatchObject({ status: "succeeded" });
  });

  it("지원하지 않는 형식·빈 파일·너무 큰 파일은 저장소에 올리기 전에 거부한다", async () => {
    const before = store.keys().length;
    await expect(upload(`${TAG}_x.exe`, MD)).rejects.toThrow("지원하지 않는 형식");
    await expect(upload(`${TAG}_y.md`, Buffer.alloc(0))).rejects.toThrow("빈 파일");
    await expect(upload(`${TAG}_z.md`, Buffer.alloc(uploadMaxBytes() + 1))).rejects.toThrow("너무 큽니다");
    expect(store.keys().length).toBe(before);
  });

  it("파싱할 수 없는 파일은 재시도 없이 asset이 failed로 표시된다", async () => {
    const r = await upload(`${TAG}_bad.pdf`, Buffer.from("이건 PDF가 아닙니다"));
    const out = await parseOnce();
    expect(out).toMatchObject({ status: "failed" });
    expect(out!.job.attempts).toBe(1); // 재시도 없음
    const a = await asset(r.assetId);
    expect(a.status).toBe("failed");
    expect(a.error).toContain("파싱 실패");
    expect(a.error).not.toContain(TAG); // 임시 경로·파일 이름이 오류 문구에 새지 않는다
  });

  it("저장소 키가 파일 소유 영역이 아니면 읽지 않는다 (다른 테넌트의 객체 읽기 방지)", async () => {
    const r = await upload(`${TAG}_d.md`, MD, "tenant");
    // 다른 테넌트의 키로 바꿔치기된 행을 가정
    await runAs(ctxOperator(), () => db.asset.update({ where: { id: r.assetId }, data: { s3Key: assetKey("99999999-9999-4999-8999-999999999999", r.assetId, "x.md") } }));
    const out = await parseOnce();
    expect(out).toMatchObject({ status: "failed" });
    expect((await asset(r.assetId)).status).toBe("uploaded");
  });

  it("저장소 읽기 실패(일시 오류)는 재시도로 예약된다", async () => {
    const r = await upload(`${TAG}_e.md`, MD, "tenant");
    await store.delete((await asset(r.assetId)).s3Key); // 객체가 아직 안 보이는 상황
    const out = await parseOnce();
    expect(out).toMatchObject({ status: "retry" });
    expect((await asset(r.assetId)).status).toBe("uploaded");
  });

  it("drain은 대기 중인 파싱 작업을 모두 처리한다", async () => {
    await upload(`${TAG}_f1.md`, MD, "tenant");
    await upload(`${TAG}_f2.md`, MD, "tenant");
    const done = await drain(W, ["ingest.parse"]);
    expect(done.filter((d) => d.status === "succeeded").length).toBeGreaterThanOrEqual(2);
  });
});

