/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck — 원래 JS였던 일회성 개발 스크립트. 타입 정리 대상이 아니다.
// 76문항 후보의 내부 작업 문서 표기 정제 백필 (2026-10-17).
// 대상: 대기(pending) 후보 중 76문항 매핑에서 온 것. 운영자가 직접 쓴 답은 건드리지 않는다.
// 원문은 meta.rawAnswer, 제거한 토큰은 meta.internalRefsRemoved에 남긴다. 이미 정제된 건(meta.rawAnswer 있음)은 건너뛰므로 여러 번 실행해도 안전하다.
// 실행(미리보기): npx tsx scripts/dev/backfill-clean.mts
//       (적용):   npx tsx scripts/dev/backfill-clean.mts --apply
import { closeDb, ctxOperator, db, runAs } from "../../src/lib/tenancy";
import { stripInternalRefs } from "../../src/lib/internalRefs";
import { findMaskHints } from "../../src/lib/masking";
import { loadEntities } from "../../src/lib/mask/entities";
import { findValidityHints } from "../../src/lib/validity";

const apply = process.argv.includes("--apply");
// 운영자 컨텍스트로 실행한다(앱 DB 역할은 RLS를 우회할 수 없다, ADR-005)
await runAs(ctxOperator(), async () => {
const rows = await db.qaCandidate.findMany({
  where: { status: "pending", asset: { filename: { startsWith: "고객QA_76" } } },
  orderBy: [{ pageNo: "asc" }, { createdAt: "asc" }],
});
const entities = await loadEntities();
let changed = 0, skipped = 0;
for (const r of rows) {
  const meta = r.meta && typeof r.meta === "object" ? r.meta : {};
  if (meta.rawAnswer) { skipped++; continue; }
  const { text, removed } = stripInternalRefs(r.answer);
  if (!removed.length) continue;
  changed++;
  const full = `${r.question}\n${text}`;
  const validity = findValidityHints(full);
  if (apply) {
    await db.qaCandidate.update({
      where: { id: r.id },
      data: {
        answer: text,
        needsValidityTag: validity.length > 0,
        validityHints: validity,
        maskHints: findMaskHints(full, entities),
        meta: { ...meta, rawAnswer: r.answer, internalRefsRemoved: removed },
      },
    });
  }
}
console.log(`${apply ? "적용" : "미리보기"}: 정제 ${changed}건, 이미 정제됨 ${skipped}건, 전체 대기 76문항 후보 ${rows.length}건`);
});
await closeDb();
