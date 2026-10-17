// 작업자 진입점 (ADR-006). 컨테이너(ECS)에서는 상시 실행, 로컬에서는 필요할 때 실행한다.
// 실행: npm run worker            (상시: 5초마다 큐 확인, Ctrl+C로 현재 작업을 마치고 종료)
//       npm run worker -- --once  (대기 중인 작업을 모두 처리하고 종료)
import { closeDb } from "../src/lib/tenancy";
import { drain, makeWorkerId, workLoop } from "../src/lib/jobs/worker";

const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);

if (process.argv.includes("--once")) {
  const done = await drain(makeWorkerId(), undefined, log);
  log(`처리 ${done.length}건 (성공 ${done.filter((d) => d.status === "succeeded").length} · 실패 ${done.filter((d) => d.status === "failed").length} · 재시도 예약 ${done.filter((d) => d.status === "retry").length})`);
  await closeDb();
  process.exitCode = done.some((d) => d.status === "failed") ? 1 : 0;
} else {
  const signal = { stopped: false };
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => void (signal.stopped = true));
  await workLoop({ signal, log });
  await closeDb();
}
