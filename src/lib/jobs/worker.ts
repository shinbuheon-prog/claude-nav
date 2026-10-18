import { randomUUID } from "node:crypto";
import { log, withLogContext } from "../log";
import { ctxSystem, runAs } from "../tenancy";
import { HEARTBEAT_MS, claimNext, complete, fail, heartbeat } from "./queue";
import { HANDLERS, REGISTERED_TYPES } from "./registry";
import { NonRetryableError, type ClaimedJob, type JobType } from "./types";

/**
 * 작업자 (ADR-006). 집기·완료·하트비트는 전역 시스템 컨텍스트, 핸들러는 작업의 테넌트로 한정한 시스템 컨텍스트에서 실행한다.
 * 로그에는 작업 id 앞 8자리·종류·결과만 남기고 payload·결과 본문은 남기지 않는다(개인정보 방지, ADR-007).
 */
export const makeWorkerId = () => `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
const asSystem = <T>(fn: () => Promise<T>) => runAs(ctxSystem(null, "worker"), fn);

export type RunOutcome = { job: ClaimedJob; status: "succeeded" | "failed" | "retry" | "lost"; summary: string };

/** 하나 집어서 실행한다. 집을 작업이 없으면 null. */
export async function runOne(workerId: string, types: readonly JobType[] = REGISTERED_TYPES): Promise<RunOutcome | null> {
  const job = await asSystem(() => claimNext(workerId, types));
  if (!job) return null;
  return withLogContext({ jobId: job.id }, () => runClaimed(workerId, job));
}

async function runClaimed(workerId: string, job: ClaimedJob): Promise<RunOutcome> {
  const t0 = Date.now();
  log.info("job.start", { jobType: job.type, attempt: job.attempts, maxAttempts: job.maxAttempts });
  const handler = HANDLERS[job.type as JobType];
  let lost = false;
  const timer = setInterval(() => {
    asSystem(() => heartbeat(job.id, workerId)).then((ok) => void (lost = lost || !ok), () => {});
  }, HEARTBEAT_MS);
  try {
    const r = await runAs(ctxSystem(job.tenantId, `job:${job.type}`), () => handler(job));
    clearInterval(timer);
    await asSystem(() => complete(job, workerId, r));
    log[r.ok ? "info" : "warn"]("job.done", { jobType: job.type, ok: r.ok, durationMs: Date.now() - t0 });
    return { job, status: r.ok ? "succeeded" : "failed", summary: r.summary };
  } catch (e) {
    clearInterval(timer);
    const retry = await asSystem(() => fail(job, workerId, e, !(e instanceof NonRetryableError)));
    log[retry ? "warn" : "error"]("job.error", { jobType: job.type, retry, attempt: job.attempts, errorName: e instanceof Error ? e.name : "Error", durationMs: Date.now() - t0 });
    return { job, status: retry ? "retry" : "failed", summary: e instanceof Error ? e.message : String(e) };
  } finally {
    clearInterval(timer);
    if (lost) log.warn("job.lock_lost", { jobType: job.type });
  }
}

/** 대기 중인 작업을 모두 처리하고 끝낸다(스케줄러·수동 실행용). 재시도 대기 중인 작업은 기다리지 않는다. */
export async function drain(workerId: string, types: readonly JobType[] = REGISTERED_TYPES): Promise<RunOutcome[]> {
  const out: RunOutcome[] = [];
  for (;;) {
    const r = await runOne(workerId, types);
    if (!r) return out;
    out.push(r);
  }
}

/** 상시 실행 루프(컨테이너 작업자). signal이 오면 지금 작업을 마치고 멈춘다. */
export async function workLoop(opts: { pollMs?: number; types?: readonly JobType[]; signal: { stopped: boolean } }) {
  const id = makeWorkerId();
  log.info("worker.start", { kind: "worker" });
  while (!opts.signal.stopped) {
    const r = await runOne(id, opts.types ?? REGISTERED_TYPES).catch((e) => {
      log.error("worker.error", { errorName: e instanceof Error ? e.name : "Error" });
      return null;
    });
    if (!r) await new Promise((res) => setTimeout(res, opts.pollMs ?? 5000));
  }
  log.info("worker.stop", { kind: "worker" });
}
