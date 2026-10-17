// RV-42: 공식 문서 변경 확인 + 일별 지표 스냅샷. 작업(docs.check)을 등록하고 이 프로세스가 바로 처리한다 (ADR-006).
// 로컬 작업 스케줄러가 하루 한 번 부르는 진입점이다. 운영에서는 jobs-schedule + 작업자가 같은 일을 한다.
// 실행: npm run docs:check            (연속 실패로 건너뛰는 문서는 건너뜀)
//       npm run docs:check -- --force (건너뛰는 문서도 다시 시도)
import { enqueue } from "../src/lib/jobs/queue";
import { drain, makeWorkerId } from "../src/lib/jobs/worker";
import { closeDb, ctxSystem, runAs } from "../src/lib/tenancy";

const force = process.argv.includes("--force");
const q = await runAs(ctxSystem(null, "docs-check"), () => enqueue({ type: "docs.check", payload: { force }, key: "docs.check", actor: "cli" }));
if (q.deduped) console.log("이미 확인 작업이 대기·진행 중입니다. 그 작업이 끝나면 결과가 /assets에 보입니다.");
const done = await drain(makeWorkerId(), ["docs.check"]);
for (const d of done) console.log(`${d.status === "succeeded" ? "완료" : d.status === "retry" ? "재시도 예약" : "실패"}: ${d.summary}`);
await closeDb();
process.exitCode = done.some((d) => d.status !== "succeeded") ? 1 : 0;
