// F3-67: 키가 등록된 모든 테넌트의 Analytics 데이터를 수집한다. 테넌트마다 작업(analytics.collect)을 등록하고 이 프로세스가 바로 처리한다 (ADR-006).
// 하루 한 번 로컬 작업 스케줄러가 부르는 진입점이다. 운영에서는 jobs-schedule + 작업자가 같은 일을 한다.
// 실행: npm run analytics:collect                 (연속 실패로 건너뛰는 테넌트는 건너뜀)
//       npm run analytics:collect -- --force       (건너뛰던 테넌트도 재시도)
//       npm run analytics:collect -- --tenant <id> (한 테넌트만)
import { enqueue } from "../src/lib/jobs/queue";
import { drain, makeWorkerId } from "../src/lib/jobs/worker";
import { closeDb, ctxSystem, db, runAs } from "../src/lib/tenancy";

const force = process.argv.includes("--force");
const i = process.argv.indexOf("--tenant");
const only = i > 0 ? process.argv[i + 1] : null;

// 키 목록은 전 테넌트 대상(시스템 컨텍스트). 수집은 작업자가 테넌트마다 그 테넌트로 한정한 컨텍스트에서 실행한다
const keys = await runAs(ctxSystem(null, "analytics-collect"), () => db.analyticsKey.findMany({ where: { status: { not: "revoked" }, ...(only ? { tenantId: only } : {}) }, include: { tenant: { select: { name: true } } } }));
if (!keys.length) console.log("수집할 테넌트가 없습니다. /usage에서 키를 등록하세요.");
const names = new Map(keys.map((k) => [k.tenantId, `${k.tenant.name} (${k.tenantId.slice(0, 8)})`]));
for (const k of keys) await runAs(ctxSystem(null, "analytics-collect"), () => enqueue({ type: "analytics.collect", tenantId: k.tenantId, payload: { force }, key: `analytics.collect:${k.tenantId}`, actor: "cli" }));
const done = await drain(makeWorkerId(), ["analytics.collect"]);
for (const d of done) console.log(`${names.get(d.job.tenantId ?? "") ?? d.job.tenantId}: ${d.status === "succeeded" ? "" : d.status === "retry" ? "재시도 예약 — " : "실패 — "}${d.summary}`);
await closeDb();
process.exitCode = done.some((d) => d.status !== "succeeded") ? 1 : 0;
