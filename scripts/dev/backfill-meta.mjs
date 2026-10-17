// RV-44: 기존 후보(pending)와 Gold에 FAQ 메타 제안값을 채운다. 기본은 미리보기, --apply면 저장.
// 이미 appliesTo가 채워진 건(사람이 확정했을 수 있음)은 건드리지 않는다. 여러 번 실행해도 안전하다.
// 실행: node --experimental-strip-types scripts/dev/backfill-meta.mjs [--apply]
import { PrismaClient } from "@prisma/client";
import { classifyCandidate } from "../../src/lib/review/classify.ts";
import { suggestMeta } from "../../src/lib/review/meta.ts";

const apply = process.argv.includes("--apply");
const prisma = new PrismaClient();

const tally = (rows, key) => rows.reduce((m, r) => ((m[key(r)] = (m[key(r)] ?? 0) + 1), m), {});
const planKey = (s) => (s.appliesTo.length ? s.appliesTo.join("+") : "(미지정)");

const cands = await prisma.qaCandidate.findMany({ where: { status: "pending" } });
const before = { bulk: 0, check: 0, hold: 0 };
const after = { bulk: 0, check: 0, hold: 0 };
const plan = [];
for (const c of cands) {
  before[classifyCandidate(c)]++;
  const s = c.appliesTo.length ? { articleType: c.articleType, audience: c.audience, appliesTo: c.appliesTo } : suggestMeta(c.question, c.answer, c.category);
  after[classifyCandidate({ ...c, appliesTo: s.appliesTo })]++;
  plan.push({ id: c.id, s, skip: c.appliesTo.length > 0 });
}
console.log(`대기 후보 ${cands.length}건`);
console.log("문서 유형:", tally(plan, (p) => p.s.articleType));
console.log("대상:", tally(plan, (p) => p.s.audience));
console.log("적용 플랜:", tally(plan, (p) => planKey(p.s)));
console.log("묶음 변화(제안값 적용 전 → 후):", JSON.stringify(before), "→", JSON.stringify(after));

const golds = await prisma.content.findMany({ where: { status: "published", type: "faq" } });
const goldPlan = golds.map((g) => ({ id: g.id, title: g.title, s: g.appliesTo.length ? null : suggestMeta(g.title, g.bodyMd, g.category) }));
console.log(`Gold ${golds.length}건 제안:`, goldPlan.map((g) => `${g.title.slice(0, 20)} → ${g.s ? `${g.s.articleType}/${g.s.audience}/${planKey(g.s)}` : "(기존 값 유지)"}`));

if (apply) {
  let n = 0;
  for (const p of plan) {
    if (p.skip) continue;
    await prisma.qaCandidate.update({ where: { id: p.id }, data: p.s });
    n++;
  }
  for (const g of goldPlan) {
    if (!g.s) continue;
    await prisma.content.update({ where: { id: g.id }, data: g.s });
    n++;
  }
  console.log(`저장: ${n}건`);
} else {
  console.log("미리보기만 했습니다. 저장하려면 --apply");
}
await prisma.$disconnect();
