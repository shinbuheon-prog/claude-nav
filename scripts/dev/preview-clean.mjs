// 내부 표기 정제 미리보기: 대기 후보 전부에 stripInternalRefs를 적용해 전/후를 출력한다. DB는 읽기만 한다.
// 실행: node --experimental-strip-types scripts/dev/preview-clean.mjs   (Node 24)
import { PrismaClient } from "@prisma/client";
import { stripInternalRefs } from "../../src/lib/internalRefs.ts";

const prisma = new PrismaClient();
const rows = await prisma.qaCandidate.findMany({ where: { status: "pending" }, orderBy: [{ pageNo: "asc" }, { createdAt: "asc" }] });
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
await prisma.$disconnect();
