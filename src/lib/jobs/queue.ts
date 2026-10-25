import { db } from "../tenancy";
import type { ClaimedJob, JobResult, JobType } from "./types";

/**
 * Postgres 작업 큐 (ADR-006). `FOR UPDATE SKIP LOCKED`로 집어 가고, 하트비트로 잠금을 연장하고,
 * 3회 지수 백오프로 재시도한다. 모든 함수는 테넌트 컨텍스트(`runAs`) 안에서 호출한다:
 * 등록은 요청의 컨텍스트로, 집기·완료·하트비트는 작업자의 전역 시스템 컨텍스트로.
 * 시각 열이 UTC `timestamp`라서 SQL에서도 `timezone('utc', now())`로 맞춘다.
 */

export const LEASE_SECONDS = 120;
export const HEARTBEAT_MS = 30_000;
const KST_OFFSET_MS = 9 * 3600_000;

/** 재시도 대기: 30초, 2분, 8분… (attempts번째 시도가 실패한 뒤 기다리는 시간) */
export function backoffSeconds(attempts: number): number {
  return 30 * 4 ** Math.max(0, attempts - 1);
}

/** 그날 00:00(KST)의 UTC 시각. 일 1회 작업의 "오늘"을 가른다(ADR-012: 지원 시간 KST). */
export function kstDayStart(now: Date): Date {
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  k.setUTCHours(0, 0, 0, 0);
  return new Date(k.getTime() - KST_OFFSET_MS);
}

/** 오류 문구에서 비밀처럼 보이는 것을 지우고 길이를 줄인다. */
export function sanitizeError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/sk-ant-[A-Za-z0-9_-]+/g, "[키]").replace(/\s+/g, " ").slice(0, 500);
}

export type EnqueueInput = {
  type: JobType;
  tenantId?: string | null; // 생략하면 NULL = 전 테넌트 대상(운영자·전역 시스템만 볼 수 있음)
  payload?: Record<string, unknown>;
  key?: string; // 진행 중인 같은 키의 작업이 있으면 새로 만들지 않는다
  runAt?: Date;
  actor?: string;
  maxAttempts?: number;
};

export async function enqueue(o: EnqueueInput): Promise<{ id: string; deduped: boolean }> {
  const payload = JSON.stringify(o.payload ?? {});
  const runAt = (o.runAt ?? new Date()).toISOString();
  const rows = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO jobs (id, type, tenant_id, job_key, payload, run_at, created_by, max_attempts)
    VALUES (gen_random_uuid(), ${o.type}, ${o.tenantId ?? null}::uuid, ${o.key ?? null}, ${payload}::jsonb,
            (${runAt}::timestamptz AT TIME ZONE 'UTC'), ${o.actor ?? null}, ${o.maxAttempts ?? 3})
    ON CONFLICT (job_key) WHERE job_key IS NOT NULL AND status IN ('queued', 'running') DO NOTHING
    RETURNING id`;
  if (rows[0]) return { id: rows[0].id, deduped: false };
  const active = await db.job.findFirst({ where: { jobKey: o.key, status: { in: ["queued", "running"] } }, select: { id: true } });
  if (!active) return enqueue(o); // 그 사이에 끝난 경우: 다시 시도
  return { id: active.id, deduped: true };
}

/** 일 1회 스케줄 등록: 오늘(KST) 이미 스케줄이 등록한 같은 종류·테넌트 작업이 있으면 건너뛴다. */
export async function enqueueDaily(o: Pick<EnqueueInput, "type" | "tenantId" | "payload" | "key" | "runAt">, now = new Date()): Promise<{ id: string | null; skipped: boolean }> {
  const since = kstDayStart(now);
  const exists = await db.job.findFirst({ where: { type: o.type, tenantId: o.tenantId ?? null, createdBy: "schedule", createdAt: { gte: since } }, select: { id: true } });
  if (exists) return { id: exists.id, skipped: true };
  const r = await enqueue({ ...o, actor: "schedule" });
  return { id: r.id, skipped: r.deduped };
}

/** 스케줄러 진입점: 공식 문서 확인 1건 + 키가 등록된 테넌트마다 수집 1건. 전역 시스템 컨텍스트에서 호출한다. */
export async function scheduleDaily(now = new Date()) {
  const docs = await enqueueDaily({ type: "docs.check", key: "docs.check" }, now);
  // ADR-014 ②: 밀린 청크 인덱싱을 하루 한 번 잡는다(docs.check가 변경 뒤 등록하는 것과 별개의 안전망). 실행 시각은 확인 뒤가 되도록 10분 늦춘다
  const index = await enqueueDaily({ type: "docs.index", key: "docs.index", runAt: new Date(now.getTime() + 10 * 60_000) }, now);
  const keys = await db.analyticsKey.findMany({ where: { status: { not: "revoked" } }, select: { tenantId: true } });
  const collects = [];
  for (const k of keys) collects.push(await enqueueDaily({ type: "analytics.collect", tenantId: k.tenantId, key: `analytics.collect:${k.tenantId}` }, now));
  const summary = await enqueueDaily({ type: "alerts.daily", key: "alerts.daily" }, now);
  // 보존 소거는 주 1회(KST 일요일)
  const sunday = new Date(now.getTime() + KST_OFFSET_MS).getUTCDay() === 0;
  const purge = sunday ? await enqueueDaily({ type: "retention.purge", key: "retention.purge" }, now) : null;
  return { docs, index, collects, summary, purge };
}

/** 잠금이 만료됐고 재시도도 남지 않은 작업을 실패로 닫는다. */
export async function failExhaustedStale(): Promise<number> {
  return db.$executeRaw`
    UPDATE jobs SET status = 'failed', last_error = '작업자가 응답하지 않았습니다(잠금 만료, 재시도 소진)',
           finished_at = timezone('utc', now()), locked_by = NULL, locked_until = NULL
    WHERE status = 'running' AND locked_until < timezone('utc', now()) AND attempts >= max_attempts`;
}

/** 다음 작업 하나를 집는다(없으면 null). 잠금이 만료된 running 작업도 다시 집는다. */
export async function claimNext(workerId: string, types: readonly string[], leaseSeconds = LEASE_SECONDS): Promise<ClaimedJob | null> {
  await failExhaustedStale();
  const rows = await db.$queryRaw<ClaimedJob[]>`
    UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_by = ${workerId},
           locked_until = timezone('utc', now()) + make_interval(secs => ${leaseSeconds}),
           started_at = COALESCE(started_at, timezone('utc', now()))
    WHERE id = (
      SELECT id FROM jobs
      WHERE type = ANY(${types as string[]})
        AND ((status = 'queued' AND run_at <= timezone('utc', now())) OR (status = 'running' AND locked_until < timezone('utc', now())))
      ORDER BY run_at, created_at
      FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING id, type, tenant_id AS "tenantId", payload, attempts, max_attempts AS "maxAttempts"`;
  return rows[0] ?? null;
}

/** 잠금 연장. 내 잠금이 아니게 됐으면(다른 작업자가 가져감) false. */
export async function heartbeat(jobId: string, workerId: string, leaseSeconds = LEASE_SECONDS): Promise<boolean> {
  const n = await db.$executeRaw`
    UPDATE jobs SET locked_until = timezone('utc', now()) + make_interval(secs => ${leaseSeconds})
    WHERE id = ${jobId}::uuid AND locked_by = ${workerId} AND status = 'running'`;
  return n > 0;
}

export async function complete(job: ClaimedJob, workerId: string, r: JobResult): Promise<void> {
  const data = JSON.stringify({ summary: r.summary, ...(r.data ?? {}) });
  await db.$executeRaw`
    UPDATE jobs SET status = ${r.ok ? "succeeded" : "failed"}, result = ${data}::jsonb, last_error = ${r.ok ? null : r.summary.slice(0, 500)},
           finished_at = timezone('utc', now()), locked_by = NULL, locked_until = NULL
    WHERE id = ${job.id}::uuid AND locked_by = ${workerId} AND status = 'running'`;
}

/** 예외로 끝난 작업: 재시도가 남았으면 백오프 뒤 다시 queued, 아니면 failed. 반환값은 재시도 여부. */
export async function fail(job: ClaimedJob, workerId: string, err: unknown, retryable: boolean): Promise<boolean> {
  const msg = sanitizeError(err);
  const retry = retryable && job.attempts < job.maxAttempts;
  const runAt = new Date(Date.now() + backoffSeconds(job.attempts) * 1000).toISOString();
  await db.$executeRaw`
    UPDATE jobs SET status = ${retry ? "queued" : "failed"}, last_error = ${msg},
           run_at = CASE WHEN ${retry} THEN (${runAt}::timestamptz AT TIME ZONE 'UTC') ELSE run_at END,
           finished_at = CASE WHEN ${retry} THEN NULL ELSE timezone('utc', now()) END,
           locked_by = NULL, locked_until = NULL
    WHERE id = ${job.id}::uuid AND locked_by = ${workerId} AND status = 'running'`;
  return retry;
}
