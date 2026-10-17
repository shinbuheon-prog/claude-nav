// F3-67: 키가 등록된 모든 테넌트의 Analytics 데이터를 수집한다. 하루 한 번 작업 스케줄러가 부르는 진입점.
// 실행: npm run analytics:collect                 (연속 실패로 건너뛰는 테넌트는 건너뜀)
//       npm run analytics:collect -- --force       (건너뛰던 테넌트도 재시도)
//       npm run analytics:collect -- --tenant <id> (한 테넌트만)
import { collectTenant } from "../src/lib/analytics/collect";
import { closeDb, ctxSystem, db, runAs } from "../src/lib/tenancy";

const force = process.argv.includes("--force");
const i = process.argv.indexOf("--tenant");
const only = i > 0 ? process.argv[i + 1] : null;

// 키 목록은 전 테넌트 대상(시스템 컨텍스트), 수집은 테넌트마다 그 테넌트로 한정한 컨텍스트에서 실행한다
const keys = await runAs(ctxSystem(null, "analytics-collect"), () => db.analyticsKey.findMany({ where: { status: { not: "revoked" }, ...(only ? { tenantId: only } : {}) }, include: { tenant: { select: { name: true } } } }));
if (!keys.length) console.log("수집할 테넌트가 없습니다. /usage에서 키를 등록하세요.");
let bad = 0;
for (const k of keys) {
  const r = await runAs(ctxSystem(k.tenantId, "analytics-collect"), () => collectTenant(k.tenantId, { force }));
  const label = `${k.tenant.name} (${k.tenantId.slice(0, 8)})`;
  if (r.skipped) {
    console.error(`${label}: 건너뜀 — ${r.skipped}`);
    bad++;
    continue;
  }
  if (r.authFailed) {
    console.error(`${label}: 키가 거부되었습니다 — 새 키를 등록하세요`);
    bad++;
    continue;
  }
  const fails = Object.entries(r.sections).filter(([, s]) => !s.ok);
  console.log(`${label}: 호출 ${r.calls}회 · ${Object.entries(r.sections).map(([n, s]) => `${n} ${s.ok ? `ok${s.rows != null ? `(${s.rows})` : ""}` : "실패"}`).join(" · ")}${r.truncated ? " · 그룹 분해 일부 생략" : ""}`);
  for (const [n, s] of fails) console.error(`  실패: ${n} — ${s.note}`);
  if (fails.length === Object.keys(r.sections).length) bad++;
}
await closeDb();
process.exitCode = bad ? 1 : 0;
