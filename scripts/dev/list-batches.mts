/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck — 원래 JS였던 일회성 개발 스크립트. 타입 정리 대상이 아니다.
// 대기 후보를 검수 묶음(bulk/check/hold)별로 나열한다. DB는 읽기만 한다.
// 실행: npx tsx scripts/dev/list-batches.mts
import { closeDb, ctxOperator, db, runAs } from "../../src/lib/tenancy";
import { classifyCandidate } from "../../src/lib/review/classify";

// 운영자 컨텍스트로 실행한다(앱 DB 역할은 RLS를 우회할 수 없다, ADR-005)
await runAs(ctxOperator(), async () => {
const rows = await db.qaCandidate.findMany({ where: { status: "pending" }, orderBy: [{ pageNo: "asc" }, { createdAt: "asc" }] });
const groups = { bulk: [], check: [], hold: [] };
for (const r of rows) {
  const m = r.meta && typeof r.meta === "object" ? r.meta : {};
  const q = m.qNums ? `Q${m.qNums.join(",")}` : r.id.slice(0, 6);
  const why = [];
  if (r.needsValidityTag) why.push("시효");
  if (Array.isArray(r.maskHints) && r.maskHints.length) why.push(`마스킹:${r.maskHints.map((h) => h.value).join("/")}`);
  if (m.verdict && m.verdict !== "✅") why.push(`판정${m.verdict}`);
  if (m.reviewNote) why.push(`메모:${m.reviewNote.slice(0, 28)}`);
  groups[classifyCandidate(r)].push(`${q}${why.length ? " [" + why.join(" · ") + "]" : ""}`);
}
for (const k of ["bulk", "check", "hold"]) console.log(`\n${k} (${groups[k].length}): ${groups[k].join(" | ")}`);
});
await closeDb();
