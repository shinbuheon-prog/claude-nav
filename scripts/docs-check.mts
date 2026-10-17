// RV-42: 공식 문서 변경 확인 + 일별 지표 스냅샷. 하루 한 번 작업 스케줄러가 부르는 진입점이다.
// 실행: npm run docs:check            (연속 실패로 건너뛰는 문서는 건너뜀)
//       npm run docs:check -- --force (건너뛰는 문서도 다시 시도)
import { checkOfficialDocs, citedInSections } from "../src/lib/docs/check";
import { takeDailySnapshot } from "../src/lib/insights/snapshot";
import { closeDb, ctxSystem, runAs } from "../src/lib/tenancy";

const force = process.argv.includes("--force");
// 전 테넌트 대상 배치: 테넌트 없는 시스템 컨텍스트 (공식 문서·재확인·지표 스냅샷)
await runAs(ctxSystem(null, "docs-check"), async () => {
const report = await checkOfficialDocs({ force });
console.log(`확인 ${report.checked}건 · 변경 없음 ${report.unchanged} · 기준선 ${report.baselines.length} · 변경 ${report.changed.length} · 실패 ${report.failed.length} · 건너뜀 ${report.skipped.length}`);
for (const c of report.changed) console.log(`  변경: ${c.code} (+${c.addedLines}/-${c.removedLines}) → 재확인 대기 FAQ ${c.affectedContents}건`);
if (report.discovery) console.log(`신규 공식 문서 후보 +${report.discovery.added} (구역별 ${JSON.stringify(report.discovery.sections)}${report.discovery.error ? `, 오류: ${report.discovery.error}` : ""})`);
for (const f of report.failed) console.error(`  실패: ${f.code} — ${f.error} (연속 ${f.failCount}회${f.failCount >= 3 ? ", 다음부터 건너뜀 — 운영자 확인 필요" : ""})`);
if (report.skipped.length) console.error(`  건너뜀(연속 실패 3회): ${report.skipped.join(", ")}`);

const ok = report.discovery && !report.discovery.error ? report.discovery : null;
const snap = await takeDailySnapshot({ officialDenominator: ok?.total, officialCited: ok ? await citedInSections(ok.ids) : undefined });
console.log(`일별 스냅샷 저장: ${snap.day} (지표 ${Object.keys(snap.metrics).length}개)`);
});
await closeDb();
