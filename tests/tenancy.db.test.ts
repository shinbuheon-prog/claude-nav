/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __setTestContext, closeDb, ctxOperator, ctxSystem, ctxTenant, db, runAs, type TenantCtx } from "../src/lib/tenancy";
import { RLS_CLASSES } from "../src/lib/tenancy/classes";

/**
 * 자동 교차 테넌트 격리 테스트 (ADR-005, 배포 게이트 G3).
 * 모든 테이블이 RLS 분류에 들어 있고 정책이 있는지 DB에서 열거해 확인하고, 분류별로 읽기·쓰기·교차 삭제를 검증한다.
 * 앱 DB 역할(RLS 비우회)로 실행되므로 실제 운영과 같은 조건이다.
 *   npm run test:db   (개발 DB에 임시 행을 만들고 직접 지운다)
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__tenancy_test__";
const D = new Date("2026-10-01T00:00:00Z");
type Who = string | null; // tenant_id (null = 공용·운영자)

describe.skipIf(!enabled)("테넌트 격리: 실제 DB", () => {
  let A = "", B = "";
  const ids: Record<string, Record<string, string>> = { content: {}, asset: {} }; // 부모 행 id (키: A·B·N)
  let changeId = "";
  const k = (w: Who) => (w === A ? "A" : w === B ? "B" : "N");

  type Entry = {
    table: string;
    delegate: string;
    make: (w: Who) => Promise<unknown>;
    tenantOf: (r: any) => Who;
    where: (w: string) => Record<string, unknown>; // 그 테넌트의 행만 가리키는 조건 (교차 삭제 시도용)
  };
  const col = (r: any) => (r.tenantId ?? null) as Who;
  const own = (w: string) => ({ tenantId: w });
  const parentTenant = (map: Record<string, Record<string, string>>, field: string, key: string) => (r: any): Who => {
    const hit = Object.entries(map[key]).find(([, id]) => id === r[field]);
    return hit ? (hit[0] === "A" ? A : hit[0] === "B" ? B : null) : ("?" as Who);
  };
  const entries = (): Entry[] => [
    // A: 테넌트 소유 + 공용
    { table: "contents", delegate: "content", make: async (w) => void (ids.content[k(w)] = (await db.content.create({ data: { type: "faq", title: `${TAG} ${k(w)}`, bodyMd: "b", tenantId: w } })).id), tenantOf: col, where: own },
    { table: "assets", delegate: "asset", make: async (w) => void (ids.asset[k(w)] = (await db.asset.create({ data: { s3Key: "", filename: `${TAG}_${k(w)}.md`, kind: "md", tenantId: w } })).id), tenantOf: col, where: own },
    { table: "qa_candidates", delegate: "qaCandidate", make: (w) => db.qaCandidate.create({ data: { assetId: ids.asset[k(w)], pageNo: 1, question: TAG, answer: "a", tenantId: w } }), tenantOf: col, where: own },
    { table: "content_reconfirm", delegate: "contentReconfirm", make: (w) => db.contentReconfirm.create({ data: { contentId: ids.content[k(w)], changeId, tenantId: w } }), tenantOf: col, where: own },
    // B: 테넌트 전용
    { table: "inquiries", delegate: "inquiry", make: (w) => db.inquiry.create({ data: { question: TAG, status: "answered", tenantId: w } }), tenantOf: col, where: own },
    { table: "users", delegate: "user", make: (w) => db.user.create({ data: { cognitoSub: `${TAG}${k(w)}${Math.random()}`, email: `${TAG}@x.test`, role: "member", tenantId: w } }), tenantOf: col, where: own },
    { table: "audit_events", delegate: "auditEvent", make: (w) => db.auditEvent.create({ data: { action: TAG, targetType: "t", tenantId: w } }), tenantOf: col, where: own },
    { table: "jobs", delegate: "job", make: (w) => db.job.create({ data: { type: TAG, tenantId: w, createdBy: TAG } }), tenantOf: col, where: own },
    { table: "ai_usage_daily", delegate: "aiUsageDaily", make: (w) => db.aiUsageDaily.create({ data: { tenantId: w, day: D, model: TAG, purpose: "answer", source: "fake" } }), tenantOf: col, where: own },
    { table: "data_exports", delegate: "dataExport", make: (w) => db.dataExport.create({ data: { tenantId: w, tenantRef: TAG, kind: "export", requestedBy: TAG } }), tenantOf: col, where: own },
    { table: "usage_uploads", delegate: "usageUpload", make: async (w) => void (ids.upload = { ...(ids.upload ?? {}), [k(w)]: (await db.usageUpload.create({ data: { tenantId: w!, source: "seed", schemaVersion: TAG, periodStart: D, periodEnd: D } })).id }), tenantOf: col, where: own },
    { table: "usage_rows", delegate: "usageRow", make: (w) => db.usageRow.create({ data: { uploadId: ids.upload[k(w)], tenantId: w!, date: D } }), tenantOf: col, where: own },
    { table: "analytics_raw", delegate: "analyticsRaw", make: (w) => db.analyticsRaw.create({ data: { tenantId: w!, endpoint: TAG, day: D, body: {}, bodyHash: "h" } }), tenantOf: col, where: own },
    { table: "analytics_daily_summary", delegate: "analyticsDailySummary", make: (w) => db.analyticsDailySummary.create({ data: { tenantId: w!, day: D, dau: 1, wau: 1, mau: 1 } }), tenantOf: col, where: own },
    { table: "analytics_user_spend", delegate: "analyticsUserSpend", make: (w) => db.analyticsUserSpend.create({ data: { tenantId: w!, period: "2026-10", userId: TAG, amountCents: "1" } }), tenantOf: col, where: own },
    { table: "analytics_adoption", delegate: "analyticsAdoption", make: (w) => db.analyticsAdoption.create({ data: { tenantId: w!, day: D, kind: "skill", key: TAG, name: "n", distinctUsers: 1 } }), tenantOf: col, where: own },
    { table: "analytics_group_names", delegate: "analyticsGroupName", make: (w) => db.analyticsGroupName.create({ data: { tenantId: w!, rbacGroupId: TAG, displayName: "n" } }), tenantOf: col, where: own },
    // 자식: 부모 가시성
    { table: "promotions", delegate: "promotion", make: (w) => db.promotion.create({ data: { contentId: ids.content[k(w)], fromScope: "personal", toScope: "dept", approvedBy: "00000000-0000-0000-0000-000000000001" } }), tenantOf: parentTenant(ids, "contentId", "content"), where: (w) => ({ contentId: ids.content[w === A ? "A" : "B"] }) },
    { table: "asset_pages", delegate: "assetPage", make: (w) => db.assetPage.create({ data: { assetId: ids.asset[k(w)], pageNo: 1, text: "t" } }), tenantOf: parentTenant(ids, "assetId", "asset"), where: (w) => ({ assetId: ids.asset[w === A ? "A" : "B"] }) },
    // C: 전역 참조
    { table: "official_docs", delegate: "officialDoc", make: (w) => db.officialDoc.create({ data: { url: `https://x.test/${TAG}/${Math.random()}`, title: TAG } }).then(() => void w), tenantOf: () => null, where: () => ({ title: TAG }) },
    { table: "official_doc_candidates", delegate: "officialDocCandidate", make: () => db.officialDocCandidate.create({ data: { url: `https://x.test/${TAG}/c${Math.random()}`, title: TAG, section: "s" } }), tenantOf: () => null, where: () => ({ title: TAG }) },
    { table: "model_prices", delegate: "modelPrice", make: () => db.modelPrice.create({ data: { model: `${TAG}${Math.random()}`, inputUsdPerMtok: 1, outputUsdPerMtok: 1, basis: "estimate", effectiveFrom: D } }), tenantOf: () => null, where: () => ({ model: { startsWith: TAG } }) },
    { table: "mask_entities", delegate: "maskEntity", make: () => db.maskEntity.create({ data: { name: `${TAG}${Math.random()}` } }), tenantOf: () => null, where: () => ({ name: { startsWith: TAG } }) },
    // D: 테넌트 메타
    { table: "tenant_entitlements", delegate: "tenantEntitlement", make: (w) => db.tenantEntitlement.create({ data: { tenantId: w!, key: TAG, valueInt: 1 } }), tenantOf: col, where: own },
    { table: "analytics_keys", delegate: "analyticsKey", make: (w) => db.analyticsKey.create({ data: { tenantId: w!, secretArn: "x" } }), tenantOf: col, where: own },
    { table: "subscriptions", delegate: "subscription", make: (w) => db.subscription.create({ data: { tenantId: w!, tier: "t", startedAt: D, renewAt: D } }), tenantOf: col, where: own },
  ];

  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      const ts = await db.tenant.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
      const tids = ts.map((t) => t.id);
      const contents = await db.content.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } });
      const assets = await db.asset.findMany({ where: { filename: { startsWith: TAG } }, select: { id: true } });
      await db.promotion.deleteMany({ where: { contentId: { in: contents.map((c) => c.id) } } });
      await db.contentReconfirm.deleteMany({ where: { contentId: { in: contents.map((c) => c.id) } } });
      await db.qaCandidate.deleteMany({ where: { assetId: { in: assets.map((a) => a.id) } } });
      await db.content.deleteMany({ where: { id: { in: contents.map((c) => c.id) } } });
      await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } }); // asset_pages cascade
      await db.inquiry.deleteMany({ where: { question: TAG } });
      await db.auditEvent.deleteMany({ where: { action: TAG } });
      for (const m of ["dataExport", "aiUsageDaily", "tenantEntitlement", "job", "user", "usageUpload", "analyticsRaw", "analyticsDailySummary", "analyticsUserSpend", "analyticsAdoption", "analyticsGroupName", "analyticsKey", "subscription"] as const) {
        await (db as any)[m].deleteMany({ where: { tenantId: { in: tids } } });
      }
      await db.usageRow.deleteMany({ where: { tenantId: { in: tids } } });
      await db.modelPrice.deleteMany({ where: { model: { startsWith: TAG } } });
      await db.maskEntity.deleteMany({ where: { name: { startsWith: TAG } } });
      await db.officialDocCandidate.deleteMany({ where: { title: TAG } });
      await db.officialDocChange.deleteMany({ where: { doc: { title: TAG } } });
      await db.officialDoc.deleteMany({ where: { title: TAG } });
      await db.tenant.deleteMany({ where: { id: { in: tids } } });
    });
  }

  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
    await runAs(ctxOperator(), async () => {
      A = (await db.tenant.create({ data: { name: `${TAG}A`, planTier: "growth", seatCount: 1 } })).id;
      B = (await db.tenant.create({ data: { name: `${TAG}B`, planTier: "growth", seatCount: 1 } })).id;
      const doc = await db.officialDoc.create({ data: { url: `https://x.test/${TAG}/base`, title: TAG } });
      changeId = (await db.officialDocChange.create({ data: { docId: doc.id, fromHash: "a", toHash: "b", addedLines: 1, removedLines: 1 } })).id;
      // 분류 A·B·child·D 행을 A·B·공용(N)에 만든다. 정책 검사 대상 행이 먼저 있어야 한다
      for (const e of entries()) {
        const cls = RLS_CLASSES[e.table];
        const owners: Who[] = cls === "A" || e.table === "promotions" || e.table === "asset_pages" ? [A, B, null] : cls === "C" ? [null] : [A, B];
        for (const w of owners) await e.make(w);
      }
    });
  });
  afterAll(async () => {
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  // ───────── 1. 열거: 분류와 정책 ─────────
  it("모든 테이블이 RLS 분류에 들어 있고, RLS가 강제(FORCE)되며 정책 4개(조회·삽입·수정·삭제)가 있다", async () => {
    const rows = await runAs(ctxOperator(), () =>
      db.$queryRaw<{ t: string; rls: boolean; force: boolean; n: bigint }[]>`
        SELECT c.relname AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
               (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS n
        FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations'`,
    );
    const names = rows.map((r) => r.t).sort();
    const unclassified = names.filter((t) => !(t in RLS_CLASSES));
    const stale = Object.keys(RLS_CLASSES).filter((t) => !names.includes(t));
    expect(unclassified, `RLS 분류(src/lib/tenancy/classes.ts)에 없는 테이블: ${unclassified.join(", ")}`).toEqual([]);
    expect(stale, `분류에는 있으나 DB에 없는 테이블: ${stale.join(", ")}`).toEqual([]);
    for (const r of rows) {
      expect(r.rls, `${r.t}: RLS 꺼짐`).toBe(true);
      expect(r.force, `${r.t}: FORCE 꺼짐`).toBe(true);
      expect(Number(r.n), `${r.t}: 정책 수`).toBe(4);
    }
  });

  it("앱 DB 연결 역할은 슈퍼유저·RLS 우회 권한이 없고 테이블 소유자도 아니다", async () => {
    const r = await runAs(ctxOperator(), () =>
      db.$queryRaw<{ u: string; su: boolean; bypass: boolean; owned: bigint }[]>`
        SELECT current_user AS u, r.rolsuper AS su, r.rolbypassrls AS bypass,
               (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user) AS owned
        FROM pg_roles r WHERE r.rolname = current_user`,
    );
    expect(r[0].su).toBe(false);
    expect(r[0].bypass).toBe(false);
    expect(Number(r[0].owned)).toBe(0);
  });

  // ───────── 2. 읽기 ─────────
  const read = async (ctx: TenantCtx, e: Entry) => runAs(ctx, () => (db as any)[e.delegate].findMany()) as Promise<any[]>;

  it("테넌트 A 세션: 자기 행만 읽고 B의 행은 한 건도 보이지 않는다 (모든 테이블)", async () => {
    for (const e of entries()) {
      const rows = await read(ctxTenant(A, "tenant_admin", "t"), e);
      const owners = rows.map(e.tenantOf);
      expect(owners.includes(B), `${e.table}: B의 행이 A에게 보임`).toBe(false);
      const cls = RLS_CLASSES[e.table];
      if (cls === "B" || cls === "D") {
        expect(owners.includes(null as Who), `${e.table}: 공용(NULL) 행이 테넌트에게 보임`).toBe(false);
        expect(owners.filter((o) => o === A).length, `${e.table}: A의 행이 안 보임`).toBeGreaterThanOrEqual(1);
      }
      if (cls === "A") {
        expect(owners.includes(A), `${e.table}: A의 행이 안 보임`).toBe(true);
        expect(owners.includes(null as Who), `${e.table}: 공용 행이 안 보임`).toBe(true);
      }
      if (cls === "C") expect(rows.length, `${e.table}: 전역 참조가 안 보임`).toBeGreaterThan(0);
    }
  });

  it("테넌트 B 세션은 A의 행을 못 본다 (대칭)", async () => {
    for (const e of entries()) {
      const rows = await read(ctxTenant(B, "member", "t"), e);
      expect(rows.map(e.tenantOf).includes(A), `${e.table}: A의 행이 B에게 보임`).toBe(false);
    }
  });

  it("테넌트 없는 일반 세션(member, tenantId 없음)은 테넌트 행을 하나도 못 보고 공용 행만 본다", async () => {
    for (const e of entries()) {
      const cls = RLS_CLASSES[e.table];
      const rows = await read({ role: "member", tenantId: null, actor: "x" }, e);
      const owners = rows.map(e.tenantOf);
      expect(owners.includes(A) || owners.includes(B), `${e.table}: 컨텍스트 없이 테넌트 행이 보임`).toBe(false);
      if (cls === "B" || cls === "D") expect(rows.filter((r) => e.tenantOf(r) === null).length, `${e.table}`).toBe(0);
    }
  });

  it("운영자는 모든 테넌트와 공용 행을 본다", async () => {
    for (const e of entries()) {
      const rows = await read(ctxOperator(), e);
      const owners = rows.map(e.tenantOf);
      const cls = RLS_CLASSES[e.table];
      if (cls !== "C") expect(owners.includes(A) && owners.includes(B), `${e.table}: 운영자가 두 테넌트를 다 못 봄`).toBe(true);
    }
  });

  it("시스템 작업: 테넌트로 한정하면 그 테넌트(+공용)만, 전역이면 모두 본다", async () => {
    for (const e of entries()) {
      const scoped = (await read(ctxSystem(A, "job"), e)).map(e.tenantOf);
      expect(scoped.includes(B), `${e.table}: 시스템(A)에게 B가 보임`).toBe(false);
      const global = (await read(ctxSystem(null, "job"), e)).map(e.tenantOf);
      if (RLS_CLASSES[e.table] !== "C") expect(global.includes(A) && global.includes(B), `${e.table}: 전역 시스템이 둘 다 못 봄`).toBe(true);
    }
  });

  it("테넌트 메타(tenants)는 자기 행만 보인다", async () => {
    const rows = await runAs(ctxTenant(A, "tenant_admin", "t"), () => db.tenant.findMany({ where: { name: { startsWith: TAG } } }));
    expect(rows.map((r) => r.id)).toEqual([A]);
  });

  it("insight_snapshots(운영자·시스템 전용)는 테넌트 세션에 비어 있고 쓰기도 거부된다", async () => {
    expect(await runAs(ctxTenant(A, "tenant_admin", "t"), () => db.insightSnapshot.findMany())).toEqual([]);
    await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => db.insightSnapshot.create({ data: { day: new Date("2000-01-01T00:00:00Z"), metrics: {} } }))).rejects.toThrow();
  });

  // ───────── 3. 쓰기 ─────────
  it("테넌트 A는 B의 tenant_id로 행을 만들 수 없다 (테넌트 소유·전용 테이블 전부)", async () => {
    for (const e of entries()) {
      const cls = RLS_CLASSES[e.table];
      if (cls === "C" || e.table === "promotions" || e.table === "asset_pages") continue; // 아래에서 따로 검사
      await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => e.make(B)), `${e.table}: A가 B의 행을 만듦`).rejects.toThrow();
    }
  });

  it("자식 테이블(promotions·asset_pages): B의 부모에 행을 붙일 수 없다", async () => {
    for (const e of entries().filter((x) => x.table === "promotions" || x.table === "asset_pages")) {
      await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => e.make(B)), `${e.table}`).rejects.toThrow();
    }
  });

  it("테넌트 세션은 공용(NULL) 행을 만들 수 없다 (분류 A)", async () => {
    for (const e of entries().filter((x) => RLS_CLASSES[x.table] === "A")) {
      await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => e.make(null)), `${e.table}: 테넌트가 공용 행을 만듦`).rejects.toThrow();
    }
  });

  it("전역 참조(official_docs 등)와 테넌트 메타는 테넌트 세션이 쓸 수 없다", async () => {
    for (const e of entries().filter((x) => RLS_CLASSES[x.table] === "C" || x.table === "analytics_keys" || x.table === "subscriptions")) {
      await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => e.make(A)), `${e.table}`).rejects.toThrow();
    }
    await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => db.tenant.update({ where: { id: A }, data: { name: `${TAG}A!` } }))).rejects.toThrow();
  });

  it("시스템 작업은 자기 테넌트에만 쓸 수 있다", async () => {
    await expect(runAs(ctxSystem(A, "job"), () => db.analyticsDailySummary.create({ data: { tenantId: B, day: new Date("2026-09-01T00:00:00Z"), dau: 1, wau: 1, mau: 1 } }))).rejects.toThrow();
    const ok = await runAs(ctxSystem(A, "job"), () => db.analyticsDailySummary.create({ data: { tenantId: A, day: new Date("2026-09-01T00:00:00Z"), dau: 1, wau: 1, mau: 1 } }));
    expect(ok.tenantId).toBe(A);
  });

  it("tenant_id를 빠뜨리면 세션의 테넌트가 들어가고, 운영자(테넌트 없음)는 공용(NULL)이 된다", async () => {
    const mine = await runAs(ctxTenant(A, "tenant_admin", "t"), () => db.content.create({ data: { type: "faq", title: `${TAG} default`, bodyMd: "b" } }));
    expect(mine.tenantId).toBe(A);
    const shared = await runAs(ctxOperator(), () => db.content.create({ data: { type: "faq", title: `${TAG} default-shared`, bodyMd: "b" } }));
    expect(shared.tenantId).toBeNull();
    const inq = await runAs(ctxTenant(A, "member", "u"), () => db.inquiry.create({ data: { question: TAG, status: "answered" } }));
    expect(inq.tenantId).toBe(A);
  });

  it("교차 삭제·수정 시도는 아무 행도 건드리지 못한다", async () => {
    for (const e of entries()) {
      const cls = RLS_CLASSES[e.table];
      if (cls === "C") continue;
      const before = await runAs(ctxOperator(), () => (db as any)[e.delegate].count({ where: e.where(B) }));
      expect(before, `${e.table}: 준비된 B 행이 없음`).toBeGreaterThan(0);
      const del = (await runAs(ctxTenant(A, "tenant_admin", "t"), () => (db as any)[e.delegate].deleteMany({ where: e.where(B) }))) as { count: number };
      expect(del.count, `${e.table}: A가 B의 행을 지움`).toBe(0);
      const after = await runAs(ctxOperator(), () => (db as any)[e.delegate].count({ where: e.where(B) }));
      expect(after, `${e.table}`).toBe(before);
    }
    const upd = await runAs(ctxTenant(A, "tenant_admin", "t"), () => db.content.updateMany({ where: { id: ids.content.B }, data: { title: `${TAG} hacked` } }));
    expect(upd.count).toBe(0);
  });

  it("P2: 시스템 작업은 published로 올릴 수 없고(트리거), 테넌트 관리자는 자기 행만 게시할 수 있다", async () => {
    await expect(runAs(ctxSystem(null, "job"), () => db.content.update({ where: { id: ids.content.N }, data: { status: "published" } }))).rejects.toThrow(/human admin role/);
    const ok = await runAs(ctxTenant(A, "tenant_admin", "t"), () => db.content.update({ where: { id: ids.content.A }, data: { status: "published" } }));
    expect(ok.status).toBe("published");
    await expect(runAs(ctxTenant(A, "tenant_admin", "t"), () => db.content.update({ where: { id: ids.content.N }, data: { status: "published" } }))).rejects.toThrow();
  });
});
