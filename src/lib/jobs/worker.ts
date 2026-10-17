import { randomUUID } from "node:crypto";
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
const short = (j: ClaimedJob) => `${j.type} ${j.id.slice(0, 8)}`;

export type RunOutcome = { job: ClaimedJob; status: "succeeded" | "failed" | "retry" | "lost"; summary: string };

/** 하나 집어서 실행한다. 집을 작업이 없으면 null. */
export async function runOne(workerId: string, types: readonly JobType[] = REGISTERED_TYPES, log: (m: string) => void = () => {}): Promise<RunOutcome | null> {
  const job = await asSystem(() => claimNext(workerId, types));
  if (!job) return null;
  log(`시작 ${short(job)} (시도 ${job.attempts}/${job.maxAttempts})`);
  const handler = HANDLERS[job.type as JobType];
  let lost = false;
  const timer = setInterval(() => {
    asSystem(() => heartbeat(job.id, workerId)).then((ok) => void (lost = lost || !ok), () => {});
  }, HEARTBEAT_MS);
  try {
    const r = await runAs(ctxSystem(job.tenantId, `job:${job.type}`), () => handler(job));
    clearInterval(timer);
    await asSystem(() => complete(job, workerId, r));
    log(`${r.ok ? "성공" : "실패"} ${short(job)}`);
    return { job, status: r.ok ? "succeeded" : "failed", summary: r.summary };
  } catch (e) {
    clearInterval(timer);
    const retry = await asSystem(() => fail(job, workerId, e, !(e instanceof NonRetryableError)));
    log(`${retry ? "재시도 예약" : "실패"} ${short(job)} — ${e instanceof Error ? e.name : "Error"}`);
    return { job, status: retry ? "retry" : "failed", summary: e instanceof Error ? e.message : String(e) };
  } finally {
    clearInterval(timer);
    if (lost) log(`주의: ${short(job)}의 잠금을 잃었습니다(다른 작업자가 가져갔을 수 있음)`);
  }
}

/** 대기 중인 작업을 모두 처리하고 끝낸다(스케줄러·수동 실행용). 재시도 대기 중인 작업은 기다리지 않는다. */
export async function drain(workerId: string, types: readonly JobType[] = REGISTERED_TYPES, log?: (m: string) => void): Promise<RunOutcome[]> {
  const out: RunOutcome[] = [];
  for (;;) {
    const r = await runOne(workerId, types, log);
    if (!r) return out;
    out.push(r);
  }
}

/** 상시 실행 루프(컨테이너 작업자). signal이 오면 지금 작업을 마치고 멈춘다. */
export async function workLoop(opts: { pollMs?: number; types?: readonly JobType[]; signal: { stopped: boolean }; log?: (m: string) => void }) {
  const id = makeWorkerId();
  opts.log?.(`작업자 시작 ${id}`);
  while (!opts.signal.stopped) {
    const r = await runOne(id, opts.types ?? REGISTERED_TYPES, opts.log).catch((e) => {
      opts.log?.(`작업자 오류: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    if (!r) await new Promise((res) => setTimeout(res, opts.pollMs ?? 5000));
  }
  opts.log?.("작업자 종료");
}
