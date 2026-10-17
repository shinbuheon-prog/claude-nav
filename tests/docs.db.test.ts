import { removeMaskFixture, seedMaskFixture } from "./helpers/mask";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __setTestContext, closeDb, ctxOperator, db } from "../src/lib/tenancy";
import { checkOfficialDocs, KEEP_BODIES, MAX_FAILS } from "../src/lib/docs/check";
import { ask } from "../src/lib/ask/ask";
import { clearReconfirms, listReconfirmGroups, pendingByContent, startRevision } from "../src/lib/docs/reconfirm";
import { approveCandidate } from "../src/lib/review/approval";
import type { FetchLike } from "../src/lib/docs/fetch";

/**
 * 공식 문서 변경 감시 흐름의 실제 DB 통합 테스트 (RV-38~42·53~56). 네트워크는 쓰지 않고 가짜 fetch로 본문을 바꿔 가며 확인한다.
 *   npm run test:db   (개발 DB에 행을 만들고 직접 지운다)
 */
const enabled = process.env.TEST_DB === "1";
const TAG = "__docs_test__";
const CODE = "T-9001";
const URL_ = "https://support.claude.com/en/articles/99999001";

let body = "# 한도\n입력 $3\n출력 $15\n";
let status = 200;
const fake: FetchLike = async () => ({ ok: status === 200, status, headers: { get: () => "text/markdown" }, text: async () => body });

const run = (over: Parameters<typeof checkOfficialDocs>[0] = {}) => checkOfficialDocs({ only: [CODE], fetchImpl: fake, minIntervalMs: 0, skipDiscovery: true, ...over });

describe.skipIf(!enabled)("공식 문서 변경 감시: 실제 DB", () => {
  let assetId = "";
  let contentId = "";
  let docId = "";
  const startedAt = new Date(); // 이 실행이 남긴 docs.check 감사 기록만 지운다

  async function cleanup() {
    await db.inquiry.deleteMany({ where: { question: "테스트 한도는 얼마인가요?" } }); // 앞선 실행이 중단되며 남긴 문의
    const doc = await db.officialDoc.findUnique({ where: { url: URL_ } });
    const assets = await db.asset.findMany({ where: { filename: { startsWith: TAG } }, select: { id: true } });
    const aids = assets.map((a) => a.id);
    const contents = await db.content.findMany({ where: { OR: [{ sourceAssetId: { in: aids } }, { officialRefs: { has: CODE } }] }, select: { id: true } });
    const cids = contents.map((c) => c.id);
    await db.auditEvent.deleteMany({ where: { OR: [{ targetId: { in: [...cids, ...(doc ? [doc.id] : [])] } }, { action: "docs.check", at: { gte: startedAt } }] } });
    await db.content.deleteMany({ where: { id: { in: cids } } }); // content_reconfirm은 cascade
    await db.asset.deleteMany({ where: { id: { in: aids } } });
    if (doc) await db.officialDoc.delete({ where: { id: doc.id } }); // 스냅샷·변경 이벤트는 cascade
  }

  beforeAll(async () => {
    __setTestContext(ctxOperator()); // 앱 DB 역할은 RLS를 우회할 수 없으므로 운영자 컨텍스트로 준비·정리한다
    await seedMaskFixture(); // 시험용 가짜 고객사명을 마스킹 사전(DB)에 넣는다
    await cleanup();
    assetId = (await db.asset.create({ data: { s3Key: "", filename: `${TAG}.md`, kind: "md", status: "decomposed", docDate: new Date("2026-09-29") } })).id;
    docId = (await db.officialDoc.create({ data: { code: CODE, title: "테스트 문서", url: URL_, relatedQ: [], tier: "verified" } })).id;
    contentId = (
      await db.content.create({
        data: { type: "faq", title: "테스트 한도는 얼마인가요?", bodyMd: "입력 $3, 출력 $15입니다.", category: "과금", status: "published", scope: "tenant", tags: [], officialRefs: [CODE], sourceAssetId: assetId, publishedAt: new Date(), validFrom: new Date("2026-09-29") },
      })
    ).id;
  });
  afterAll(async () => {
    await cleanup();
    await removeMaskFixture();
    __setTestContext(null);
    await closeDb();
  });

  it("첫 수집은 기준선이고 재확인을 만들지 않는다", async () => {
    const r = await run();
    expect(r.baselines).toEqual([CODE]);
    expect(r.changed).toHaveLength(0);
    const snaps = await db.officialDocSnapshot.findMany({ where: { docId } });
    expect(snaps).toHaveLength(1);
    expect(snaps[0].isBaseline).toBe(true);
    expect((await pendingByContent([contentId])).size).toBe(0);
  });

  it("같은 본문이면 변경 없음", async () => {
    const r = await run();
    expect(r.unchanged).toBe(1);
    expect(await db.officialDocChange.count({ where: { docId } })).toBe(0);
  });

  it("본문이 바뀌면 변경 이벤트와 FAQ별 재확인 행이 생기고, 게시는 유지된다", async () => {
    body = "# 한도\n입력 $4\n출력 $15\n";
    const r = await run();
    expect(r.changed).toHaveLength(1);
    expect(r.changed[0]).toMatchObject({ code: CODE, addedLines: 1, removedLines: 1, affectedContents: 1 });
    const ch = await db.officialDocChange.findFirstOrThrow({ where: { docId } });
    expect(ch.numberChanges).toEqual({ added: ["$4"], removed: ["$3"] });
    expect(ch.diffText).toContain("- 입력 $3");
    expect((await pendingByContent([contentId])).get(contentId)).toBe(1);
    expect((await db.content.findUniqueOrThrow({ where: { id: contentId } })).status).toBe("published");
    const groups = await listReconfirmGroups();
    expect(groups.find((g) => g.docCode === CODE)?.contents.map((c) => c.contentId)).toEqual([contentId]);
  });

  it("영향 없음으로 해소하면 verified_at만 갱신하고 valid_from은 그대로 둔다", async () => {
    const rc = await db.contentReconfirm.findFirstOrThrow({ where: { contentId, status: "pending" } });
    const r = await clearReconfirms([rc.id], "원문 확인: 영향 없음");
    expect(r).toEqual({ cleared: 1, verified: 1 });
    const c = await db.content.findUniqueOrThrow({ where: { id: contentId } });
    expect(c.verifiedAt).not.toBeNull();
    expect(c.validFrom?.toISOString().slice(0, 10)).toBe("2026-09-29");
    expect((await pendingByContent([contentId])).size).toBe(0);
    // 이미 해소한 행을 다시 해소해도 아무 일도 없다
    expect(await clearReconfirms([rc.id])).toEqual({ cleared: 0, verified: 0 });
  });

  it("문의 답변: 재확인 대기 중이면 B와 안내 문구, 해소하면 캐시를 쓰지 않고 A와 확인일로 바뀐다 (RV-41·60)", async () => {
    // 앞 테스트에서 해소했으므로 먼저 같은 문서를 한 번 더 바꿔 대기 상태를 만든다
    body = "# 한도\n입력 $4.5\n출력 $15\n";
    await run();
    const q = "테스트 한도는 얼마인가요?";
    const pending = await ask(q);
    expect(pending.stage).toBe("faq_direct");
    expect(pending.tier).toBe("B");
    expect(pending.citations[0].reconfirmPending).toBe(true);
    expect(pending.notice).toContain("재확인 중");
    const again = await ask(q); // 상태가 그대로면 캐시를 쓴다
    expect(again.stage).toBe("cached");
    expect(again.tier).toBe("B");
    const rc = await db.contentReconfirm.findFirstOrThrow({ where: { contentId, status: "pending" } });
    await clearReconfirms([rc.id], "시연: 영향 없음");
    const cleared = await ask(q); // 상태가 바뀌었으니 캐시를 쓰지 않는다
    expect(cleared.stage).toBe("faq_direct");
    expect(cleared.tier).toBe("A");
    expect(cleared.notice).toContain("공식 문서 확인");
    expect(cleared.notice).not.toContain("재확인 중");
    await db.inquiry.deleteMany({ where: { question: q } });
  });

  it("변경이 두 번 이어지면 둘 다 해소해야 마지막 확인일이 올라간다", async () => {
    body = "# 한도\n입력 $5\n출력 $15\n";
    await run();
    body = "# 한도\n입력 $5\n출력 $20\n";
    await run();
    const rows = await db.contentReconfirm.findMany({ where: { contentId, status: "pending" }, orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(2);
    const before = (await db.content.findUniqueOrThrow({ where: { id: contentId } })).verifiedAt!;
    expect(await clearReconfirms([rows[0].id])).toEqual({ cleared: 1, verified: 0 });
    expect((await db.content.findUniqueOrThrow({ where: { id: contentId } })).verifiedAt!.getTime()).toBe(before.getTime());
    expect(await clearReconfirms([rows[1].id])).toEqual({ cleared: 1, verified: 1 });
  });

  it("본문은 최근 3판만 남기고 이전은 해시만 보존한다", async () => {
    for (const v of ["6", "7", "8"]) {
      body = `# 한도\n입력 $${v}\n출력 $20\n`;
      await run();
    }
    const snaps = await db.officialDocSnapshot.findMany({ where: { docId }, orderBy: { fetchedAt: "desc" } });
    expect(snaps.length).toBeGreaterThan(KEEP_BODIES);
    expect(snaps.slice(0, KEEP_BODIES).every((s) => s.body !== null)).toBe(true);
    expect(snaps.slice(KEEP_BODIES).every((s) => s.body === null && s.contentHash.length === 64)).toBe(true);
  });

  it("내용 수정이 필요하면 새 FAQ로 개정하고 이전 FAQ는 폐기·연결된다 (본문 덮어쓰기 없음)", async () => {
    const rev = await startRevision(contentId);
    expect(rev.created).toBe(true);
    expect((await startRevision(contentId)).created).toBe(false); // 중복 생성 없음
    const cand = await db.qaCandidate.findUniqueOrThrow({ where: { id: rev.candidateId } });
    expect(cand.question).toBe("테스트 한도는 얼마인가요?");
    const c = await approveCandidate(cand.id, { question: cand.question, answer: "입력 $8, 출력 $20입니다.", category: "과금", validFrom: null, maskConfirmed: true, validityConfirmed: false });
    const old = await db.content.findUniqueOrThrow({ where: { id: contentId } });
    expect(old.status).toBe("retired");
    expect(old.supersededBy).toBe(c.id);
    expect(old.bodyMd).toBe("입력 $3, 출력 $15입니다."); // 이전 판은 그대로
    expect(c.officialRefs).toEqual([CODE]); // 공식 근거를 이어받음
    expect(c.verifiedAt).not.toBeNull();
    expect(await db.contentReconfirm.count({ where: { contentId, status: "pending" } })).toBe(0);
    contentId = c.id; // 이후 테스트는 개정본 기준
  });

  it("연속 3회 실패하면 건너뛰고, 강제 재시도하면 복구된다", async () => {
    status = 500;
    for (let i = 1; i <= MAX_FAILS; i++) {
      const r = await run();
      expect(r.failed).toHaveLength(1);
      expect(r.failed[0].failCount).toBe(i);
    }
    const skipped = await run();
    expect(skipped.skipped).toEqual([CODE]);
    expect(skipped.checked).toBe(0);
    status = 200;
    const forced = await run({ force: true });
    expect(forced.failed).toHaveLength(0);
    expect((await db.officialDoc.findUniqueOrThrow({ where: { id: docId } })).failCount).toBe(0);
  });

  it("고정 근거(watch=false)는 수집하지 않는다", async () => {
    await db.officialDoc.update({ where: { id: docId }, data: { watch: false } });
    const r = await run();
    expect(r.checked).toBe(0);
  });
});
