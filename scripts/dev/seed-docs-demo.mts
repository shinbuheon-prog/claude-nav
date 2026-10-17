// 데모용 "공식 문서 변경 → 재확인" 시나리오 샘플을 넣거나(기본) 지운다(--clean).
// 내용은 전부 "(시연용 샘플)"로 표시한 가짜 문서·가짜 FAQ이며 실제 제품 사실이나 가격을 담지 않는다 (DM-83).
// 실행: npm run seed:docs-demo [-- --clean]
import { closeDb, ctxOperator, db, runAs } from "../../src/lib/tenancy";
import { checkOfficialDocs } from "../../src/lib/docs/check";
import { clearReconfirms } from "../../src/lib/docs/reconfirm";

const CODE = "T-DEMO";
const URL_ = "https://support.claude.com/en/articles/99999003";
const ASSET = "__demo_sample__.md";
const PREFIX = "(시연용 샘플)";

export const SAMPLE = {
  cleared: { q: `${PREFIX} 관리자가 조직 단위로 켜고 끌 수 있는 기능이 있나요?`, a: "시연용 샘플 답변입니다. 실제 서비스에서는 당사가 검수한 답변과 공식 문서 링크가 이 자리에 표시됩니다." },
  pending: { q: `${PREFIX} 사용자 초대는 누가 할 수 있나요?`, a: "시연용 샘플 답변입니다. 공식 문서가 바뀌면 이 답은 '재확인 필요'로 바뀌고, 담당자가 확인한 뒤에만 다시 신뢰 표시를 얻습니다." },
};

async function clean() {
  const doc = await db.officialDoc.findUnique({ where: { url: URL_ } });
  const assets = await db.asset.findMany({ where: { filename: ASSET }, select: { id: true } });
  const aids = assets.map((a) => a.id);
  const cs = await db.content.findMany({ where: { OR: [{ sourceAssetId: { in: aids } }, { officialRefs: { has: CODE } }] }, select: { id: true } });
  const cids = cs.map((c) => c.id);
  await db.inquiry.deleteMany({ where: { question: { startsWith: PREFIX } } });
  await db.qaCandidate.deleteMany({ where: { assetId: { in: aids } } });
  await db.auditEvent.deleteMany({ where: { targetId: { in: [...cids, ...(doc ? [doc.id] : [])] } } });
  await db.content.deleteMany({ where: { id: { in: cids } } });
  await db.asset.deleteMany({ where: { id: { in: aids } } });
  if (doc) await db.officialDoc.delete({ where: { id: doc.id } });
  console.log(`샘플 정리 완료 (FAQ ${cids.length}건, 문서 ${doc ? 1 : 0}건)`);
}

async function seed() {
  await clean();
  const asset = await db.asset.create({ data: { s3Key: "", filename: ASSET, kind: "md", status: "decomposed", docDate: new Date() } });
  await db.officialDoc.create({ data: { code: CODE, title: `${PREFIX} 공식 문서`, url: URL_, relatedQ: [], tier: "verified" } });
  const mk = (t: { q: string; a: string }) =>
    db.content.create({ data: { type: "faq", title: t.q, bodyMd: t.a, category: "기능", status: "published", scope: "tenant", tags: [], officialRefs: [CODE], appliesTo: ["enterprise"], audience: "admin", sourceAssetId: asset.id, publishedAt: new Date(), validFrom: new Date(Date.now() - 20 * 86_400_000) } });
  const cleared = await mk(SAMPLE.cleared);
  await mk(SAMPLE.pending);
  let body = "# 시연용 샘플 문서\n관리 항목 A: 10개\n관리 항목 B: 설정 가능\n초대 가능 역할: 소유자, 관리자\n";
  const fake = async () => ({ ok: true, status: 200, headers: { get: () => "text/markdown" }, text: async () => body });
  const opt = { only: [CODE], fetchImpl: fake as never, minIntervalMs: 0, skipDiscovery: true };
  await checkOfficialDocs(opt); // 기준선
  body = "# 시연용 샘플 문서\n관리 항목 A: 15개\n관리 항목 B: 설정 가능\n초대 가능 역할: 소유자, 관리자, 팀 리더\n신규: 항목 C 추가\n";
  await checkOfficialDocs(opt); // 변경 감지 → 두 FAQ 모두 재확인 대기
  // 한 건은 담당자가 확인해 해소한 상태로 만든다 (A 등급 + 확인일 표시용)
  const rc = await db.contentReconfirm.findFirstOrThrow({ where: { contentId: cleared.id, status: "pending" } });
  await clearReconfirms([rc.id], "시연용: 영향 없음 확인");
  console.log("샘플 시나리오 준비 완료: FAQ 2건 (해소 1 · 재확인 대기 1)");
}

await runAs(ctxOperator(), async () => {
  if (process.argv.includes("--clean")) await clean();
  else await seed();
});
await closeDb();
