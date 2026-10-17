import { removeMaskFixture, seedMaskFixture } from "./helpers/mask";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __setTestContext, closeDb, ctxOperator, db, runAs, type TenantRole, type TxClient } from "../src/lib/tenancy";
import { approveCandidate, bulkApprove } from "../src/lib/review/approval";
import { PLACEHOLDER_QUESTION } from "../src/lib/review/gates";

/**
 * 실제 DB 통합 테스트. 개발 DB에 행을 만들고 직접 지우므로 명시적으로 켠 때만 돈다.
 *   npm run test:db        (docker의 claude-nav-db가 떠 있어야 한다)
 * 일반 npm test에서는 건너뛴다.
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__gate_test__";

class Rollback extends Error {}
/** 주어진 역할로 트랜잭션을 열어 fn을 실행하고 항상 롤백한다. fn이 던지는 오류는 그대로 전달한다. */
async function inRole(role: TenantRole, fn: (tx: TxClient) => Promise<void>) {
  try {
    await runAs({ role, tenantId: null, actor: "test" }, () =>
      db.$transaction(async (tx) => {
        await fn(tx);
        throw new Rollback();
      }),
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const baseEdits = { question: "감사 로그는 어떤 플랜에서 제공되나요?", answer: "감사 로그는 Enterprise 플랜에서만 제공됩니다.", category: "보안", validFrom: null as string | null, maskConfirmed: true, validityConfirmed: false };

describe.skipIf(!enabled)("승인 게이트: 실제 DB", () => {
  let assetId = "";
  let bulkAssetId = "";

  async function cleanup() {
    const assets = await db.asset.findMany({ where: { filename: { startsWith: TAG } }, select: { id: true } });
    const ids = assets.map((a) => a.id);
    if (!ids.length) return;
    const contents = await db.content.findMany({ where: { sourceAssetId: { in: ids } }, select: { id: true } });
    const cids = contents.map((c) => c.id);
    if (cids.length) await db.auditEvent.deleteMany({ where: { targetId: { in: cids } } });
    await db.content.deleteMany({ where: { sourceAssetId: { in: ids } } });
    await db.asset.deleteMany({ where: { id: { in: ids } } }); // 페이지·후보는 cascade
  }

  // confidence 0.9: 일괄 승인 분류는 신뢰도 하한(0.8)을 요구한다. 단건 승인 테스트에는 영향이 없다.
  const cand = (aid: string, over: Record<string, unknown> = {}) =>
    db.qaCandidate.create({ data: { assetId: aid, pageNo: 1, question: baseEdits.question, answer: baseEdits.answer, category: "보안", confidence: 0.9, appliesTo: ["enterprise"], ...over } });
  const publishedFrom = (aid: string) => db.content.count({ where: { sourceAssetId: aid } });

  beforeAll(async () => {
    __setTestContext(ctxOperator()); // 앱 DB 역할은 RLS를 우회할 수 없으므로 운영자 컨텍스트로 준비·정리한다
    await seedMaskFixture(); // 시험용 가짜 고객사명을 마스킹 사전(DB)에 넣는다
    await cleanup(); // 이전 실행이 중단되며 남긴 행
    assetId = (await db.asset.create({ data: { s3Key: "", filename: `${TAG}_single.md`, kind: "md", status: "decomposed", docDate: new Date("2026-09-29") } })).id;
    bulkAssetId = (await db.asset.create({ data: { s3Key: "", filename: `${TAG}_bulk.md`, kind: "md", status: "decomposed", docDate: new Date("2026-09-29") } })).id;
  });
  afterAll(async () => {
    await cleanup();
    await removeMaskFixture();
    __setTestContext(null);
    await closeDb();
  });

  it("마스킹 확인이 없으면 막고, 후보는 대기 상태로 남으며 Gold는 생기지 않는다", async () => {
    const c = await cand(assetId);
    await expect(approveCandidate(c.id, { ...baseEdits, maskConfirmed: false })).rejects.toThrow("마스킹 확인 체크가 필요합니다.");
    expect((await db.qaCandidate.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("pending");
    expect(await publishedFrom(assetId)).toBe(0);
  });

  it("시효 플래그가 있으면 확인 체크와 valid_from 없이는 막는다", async () => {
    const c = await cand(assetId, { needsValidityTag: true });
    await expect(approveCandidate(c.id, baseEdits)).rejects.toThrow("시효 정보 확인 체크가 필요합니다.");
    await expect(approveCandidate(c.id, { ...baseEdits, validityConfirmed: true })).rejects.toThrow("valid_from이 필요합니다.");
    expect(await publishedFrom(assetId)).toBe(0);
  });

  it("질문이 복원되지 않았거나 마스킹 후보가 남아 있으면 막는다", async () => {
    const c1 = await cand(assetId, { question: `${PLACEHOLDER_QUESTION} Q26 · 보안` });
    await expect(approveCandidate(c1.id, { ...baseEdits, question: c1.question })).rejects.toThrow("질문 문장을 먼저 복원하세요.");
    const c2 = await cand(assetId);
    await expect(approveCandidate(c2.id, { ...baseEdits, answer: "문의는 someone@example.com 으로 주세요." })).rejects.toThrow("someone@example.com");
    expect(await publishedFrom(assetId)).toBe(0);
  });

  it("모든 게이트를 통과하면 Gold로 게시하고 출처·시효·감사 기록을 남긴다", async () => {
    const c = await cand(assetId, { pageNo: 3 });
    const content = await approveCandidate(c.id, baseEdits);
    expect(content.status).toBe("published");
    expect(content.tenantId).toBeNull();
    expect(content.publishedBy).toBe("cm_operator");
    expect(content.validFrom?.toISOString().slice(0, 10)).toBe("2026-09-29"); // 문서 날짜가 기본값
    expect(content.sourceRefs).toEqual([{ assetId, pageNo: 3, filename: `${TAG}_single.md` }]);
    const after = await db.qaCandidate.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.status).toBe("accepted");
    expect(after.contentId).toBe(content.id);
    expect(await db.auditEvent.count({ where: { action: "candidate.approve", targetId: content.id } })).toBe(1);
    await expect(approveCandidate(c.id, baseEdits)).rejects.toThrow("이미 처리된 후보입니다.");
  });

  it("일괄 승인은 플래그 없는 건만 올리고 나머지는 대기 상태로 남긴다", async () => {
    await cand(bulkAssetId, { question: "플랜 A는 무엇인가요?" });
    await cand(bulkAssetId, { question: "플랜 B는 무엇인가요?" });
    await cand(bulkAssetId, { question: "시효가 있는 질문인가요?", needsValidityTag: true });
    await cand(bulkAssetId, { question: "마스킹 후보가 있는 질문인가요?", maskHints: [{ type: "email", value: "a@b.co" }] });
    await cand(bulkAssetId, { question: `${PLACEHOLDER_QUESTION} Q9` });
    // 저장된 힌트는 비었지만 본문에 고객사명이 있는 건: 선별은 통과하나 마지막 게이트에서 걸려 건너뛴다
    await cand(bulkAssetId, { question: "가나다상사는 어떤 플랜을 쓰나요?" });
    // 원본이 즉답으로 확정하지 않은 건, 검수 메모가 있는 건, 확정되지 않은 문구가 있는 건, 신뢰도가 낮은 건
    await cand(bulkAssetId, { question: "내부 확인 항목인가요?", meta: { verdict: "🏢" } });
    await cand(bulkAssetId, { question: "병합 권장 항목인가요?", meta: { verdict: "✅", reviewNote: "Q22와 중복 — 병합 권장" } });
    await cand(bulkAssetId, { question: "확정되지 않은 항목인가요?", answer: "증액 승인 흐름은 조건 확인 중입니다." });
    await cand(bulkAssetId, { question: "신뢰도가 낮은 항목인가요?", confidence: 0.3 });
    // RV-44: 적용 플랜이 미지정인 건은 일괄 승인에서 제외한다
    await cand(bulkAssetId, { question: "적용 플랜이 정해지지 않은 항목인가요?", appliesTo: [] });
    const r = await bulkApprove(bulkAssetId);
    expect(r.ok).toBe(2);
    expect(r.skipped).toBe(9);
    expect(r.flaggedExcluded).toBe(9);
    expect(await publishedFrom(bulkAssetId)).toBe(2);
    // 승인된 FAQ에는 후보의 메타가 그대로 넘어간다 (RV-43)
    const gold = await db.content.findMany({ where: { sourceAssetId: bulkAssetId } });
    expect(gold.every((g) => g.appliesTo.join() === "enterprise" && g.articleType === "faq" && g.audience === "both")).toBe(true);
  });

  it("DB 트리거: 사람 역할이 아니면 Gold 게시를 거부한다 (P2)", async () => {
    const data = { type: "faq" as const, title: "트리거 검증", bodyMd: "본문", status: "published" as const, scope: "tenant" as const, tags: [], sourceAssetId: assetId };
    await expect(inRole("system", async (tx) => void (await tx.content.create({ data })))).rejects.toThrow(/human admin role/);
    await expect(inRole("member", async (tx) => void (await tx.content.create({ data })))).rejects.toThrow(/row-level security|human admin role/);
  });

  it("DB 트리거: 운영자 역할은 게시할 수 있고, 초안 상태는 어느 역할이든 만들 수 있다", async () => {
    const data = { type: "faq" as const, title: "트리거 검증", bodyMd: "본문", scope: "tenant" as const, tags: [], sourceAssetId: assetId };
    await inRole("cm_operator", async (tx) => void (await tx.content.create({ data: { ...data, status: "published" } })));
    await inRole("system", async (tx) => void (await tx.content.create({ data: { ...data, status: "draft" } })));
    expect(await db.content.count({ where: { title: "트리거 검증" } })).toBe(0); // 전부 롤백됨
  });
});
