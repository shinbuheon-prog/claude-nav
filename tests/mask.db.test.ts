import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { addEntity, clearEntityCache, entityDictionaryEmpty, importEntities, listEntities, loadEntities, retireEntity } from "../src/lib/mask/entities";
import { checkApprovalGates } from "../src/lib/review/gates";
import { findMaskHints } from "../src/lib/masking";
import { __setTestContext, closeDb, ctxOperator, ctxTenant, db, runAs } from "../src/lib/tenancy";

/**
 * 마스킹 사전(DB) 통합 테스트 (T15, B5). 실제 DB·앱 역할(RLS 비우회). 시험용 가짜 이름만 쓴다.
 *   npm run test:db   (이름 접두사로 만든 행을 직접 지운다 — 실제 사전 행은 건드리지 않는다)
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__mask_test__";
const nm = (s: string) => `${TAG}${s}`;
const startedAt = new Date(Date.now() - 1000);

describe.skipIf(!enabled)("마스킹 사전: 실제 DB", () => {
  async function cleanup() {
    await runAs(ctxOperator(), async () => {
      await db.maskEntity.deleteMany({ where: { name: { startsWith: TAG } } });
      await db.auditEvent.deleteMany({ where: { action: { in: ["mask.entity_add", "mask.entity_retire"] }, at: { gte: startedAt } } }); // 이 시험이 남긴 이벤트만
    });
    clearEntityCache();
  }
  beforeAll(async () => {
    __setTestContext(ctxOperator());
    await cleanup();
  });
  afterEach(cleanup);
  afterAll(async () => {
    await cleanup();
    __setTestContext(null);
    await closeDb();
  });

  it("추가하면 활성 목록에 들어가고, 같은 이름(대소문자 무시)·너무 짧은 이름은 거부한다", async () => {
    const r = await addEntity(nm("가나다상사"), "tester");
    expect(r.ok).toBe(true);
    expect(await loadEntities()).toContain(nm("가나다상사"));
    expect(await addEntity(nm("가나다상사"), "tester")).toEqual({ ok: false, message: "이미 등록된 이름입니다." });
    expect(await addEntity(nm("ABC"), "tester")).toMatchObject({ ok: true });
    expect(await addEntity(nm("abc"), "tester")).toMatchObject({ ok: false }); // ABC와 대소문자만 다른 같은 이름
    expect(await addEntity("가", "tester")).toMatchObject({ ok: false });
  });

  it("대소문자만 다른 같은 이름은 DB 유일 인덱스로도 막힌다", async () => {
    await runAs(ctxOperator(), () => db.maskEntity.create({ data: { name: nm("Dup") } }));
    await expect(runAs(ctxOperator(), () => db.maskEntity.create({ data: { name: nm("dUP") } }))).rejects.toThrow();
  });

  it("퇴역은 행을 지우지 않고 이력을 남기며, 활성 목록에서 빠지고 같은 이름을 다시 등록할 수 있다", async () => {
    const r = (await addEntity(nm("퇴역대상"), "tester")) as { ok: true; id: string };
    expect(await retireEntity(r.id)).toBe(true);
    expect(await retireEntity(r.id)).toBe(false); // 이미 퇴역
    expect(await loadEntities()).not.toContain(nm("퇴역대상"));
    const rows = (await listEntities()).filter((x) => x.name === nm("퇴역대상"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "retired" });
    expect(rows[0].retiredAt).not.toBeNull();
    expect(await addEntity(nm("퇴역대상"), "tester")).toMatchObject({ ok: true });
  });

  it("감사 기록에는 이름이 아니라 id만 남는다 (사전 자체가 민감 정보)", async () => {
    const r = (await addEntity(nm("비밀이름"), "tester")) as { ok: true; id: string };
    const ev = await runAs(ctxOperator(), () => db.auditEvent.findMany({ where: { action: "mask.entity_add", targetId: r.id } }));
    expect(ev).toHaveLength(1);
    expect(JSON.stringify({ a: ev[0].action, t: ev[0].targetId, d: ev[0].diff })).not.toContain("비밀이름");
  });

  it("목록 들여오기는 이미 있는 이름을 건너뛰고 건수만 돌려준다", async () => {
    await addEntity(nm("이미있음"), "tester");
    const r = await importEntities([nm("이미있음"), nm("새이름1"), nm("새이름2")], "tester");
    expect(r).toEqual({ added: 2, skipped: 1 });
  });

  it("사전의 이름이 마스킹 후보와 승인 게이트에 반영된다 (사전을 바꾸면 곧바로)", async () => {
    const name = nm("한글회사");
    const text = `${name}은 도입을 검토 중입니다.`;
    expect(findMaskHints(text, await loadEntities()).some((h) => h.value === name)).toBe(false);
    await addEntity(name, "tester");
    const entities = await loadEntities();
    expect(findMaskHints(text, entities)).toContainEqual({ type: "entity", value: name });
    const edits = { question: "도입 문의", answer: text, validFrom: null, maskConfirmed: true, validityConfirmed: false };
    expect(checkApprovalGates({ status: "pending", needsValidityTag: false }, edits, entities)).toContain("마스킹 후보가 남아 있습니다");
    expect(checkApprovalGates({ status: "pending", needsValidityTag: false }, { ...edits, answer: "○○사는 도입을 검토 중입니다." }, entities)).toBeNull();
  });

  it("사전이 비었는지 알 수 있다 (활성 행 수 기준)", async () => {
    const before = await entityDictionaryEmpty();
    await addEntity(nm("하나"), "tester");
    expect(await entityDictionaryEmpty()).toBe(false);
    expect(typeof before).toBe("boolean");
  });

  it("고객 역할은 사전을 읽을 수 있지만(마스킹 확인용) 바꿀 수 없다 (분류 C)", async () => {
    await addEntity(nm("읽기용"), "tester");
    const T = "11111111-1111-4111-8111-111111111111";
    const seen = await runAs(ctxTenant(T, "tenant_admin"), () => db.maskEntity.findMany({ where: { name: nm("읽기용") } }));
    expect(seen).toHaveLength(1);
    await expect(runAs(ctxTenant(T, "tenant_admin"), () => db.maskEntity.create({ data: { name: nm("침입") } }))).rejects.toThrow();
    const r = await runAs(ctxTenant(T, "tenant_admin"), () => db.maskEntity.updateMany({ where: { name: nm("읽기용") }, data: { status: "retired" } }));
    expect(r.count).toBe(0);
  });
});
