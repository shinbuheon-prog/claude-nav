/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck — 원래 JS였던 일회성 개발 스크립트. 타입 정리 대상이 아니다.
// 내부 표기 정제 미리보기: 대기 후보 전부에 stripInternalRefs를 적용해 전/후를 출력한다. DB는 읽기만 한다.
// 실행: npx tsx scripts/dev/preview-clean.mts   (Node 24)
import { closeDb, ctxOperator, db, runAs } from "../../src/lib/tenancy";
import { stripInternalRefs } from "../../src/lib/internalRefs";

// 운영자 컨텍스트로 실행한다(앱 DB 역할은 RLS를 우회할 수 없다, ADR-005)
await runAs(ctxOperator(), async () => {
const rows = await db.qaCandidate.findMany({ where: { status: "pending" }, orderBy: [{ pageNo: "asc" }, { createdAt: "asc" }] });
let changed = 0;
for (const r of rows) {
  const { text, removed } = stripInternalRefs(r.answer);
  if (!removed.length) continue;
  changed++;
  const q = (r.meta && r.meta.qNums) ? `Q${r.meta.qNums.join(",")}` : r.id.slice(0, 6);
  console.log(`\n[${q}] 제거: ${removed.join(" | ")}`);
  console.log(`  전: ${r.answer.replace(/\s+/g, " ").slice(0, 400)}`);
  console.log(`  후: ${text.replace(/\s+/g, " ").slice(0, 400)}`);
}
console.log(`\n정제 대상 ${changed}건 / 전체 ${rows.length}건`);
});
await closeDb();
