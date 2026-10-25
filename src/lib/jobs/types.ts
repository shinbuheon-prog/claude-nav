/** 비동기 작업 (ADR-006, B3). 새 작업 종류는 여기와 registry.ts, handlers.ts에 같이 추가한다. */
export const JOB_TYPES = ["docs.check", "docs.index", "analytics.collect", "ai.decompose", "ingest.parse", "alerts.dispatch", "alerts.daily", "retention.purge", "tenant.export", "tenant.delete"] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** 핸들러 결과. ok=false는 "처리했으나 실패"(재시도하지 않고 failed로 남김), 예외는 재시도 대상이다. 개인정보·질문 원문을 넣지 않는다. */
export type JobResult = { ok: boolean; summary: string; data?: Record<string, unknown> };

export type ClaimedJob = {
  id: string;
  type: string;
  tenantId: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
};

export type JobHandler = (job: ClaimedJob) => Promise<JobResult>;

/** 재시도해도 소용없는 오류(키 거부·크레딧 없음 등). 곧바로 failed로 남긴다. */
export class NonRetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableError";
  }
}

export const JOB_STATUS = ["queued", "running", "succeeded", "failed"] as const;
export type JobStatus = (typeof JOB_STATUS)[number];
