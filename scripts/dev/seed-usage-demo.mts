// F3-78: 시연용 가상 데이터를 전용 테넌트에 넣거나(기본) 지운다(--clean).
// 실행: npm run seed:usage-demo [-- --clean]
import { cleanDemo, seedDemo } from "../../src/lib/analytics/seed";
import { closeDb, ctxOperator, runAs } from "../../src/lib/tenancy";

await runAs(ctxOperator(), async () => {
if (process.argv.includes("--clean")) {
  console.log(`시연 테넌트 ${await cleanDemo()}개와 수집 데이터를 지웠습니다.`);
} else {
  const { tenantId, report } = await seedDemo();
  console.log(`시연 테넌트 ${tenantId.slice(0, 8)} 에 가상 데이터를 넣었습니다 (호출 ${report.calls}회)`);
  for (const [k, v] of Object.entries(report.sections)) console.log(`  ${k}: ${v.ok ? "ok" : "실패"}${v.rows != null ? ` ${v.rows}행` : ""}${v.note ? ` — ${v.note}` : ""}`);
}
});
await closeDb();
