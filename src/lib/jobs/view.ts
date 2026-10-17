import { db } from "../tenancy";
import type { JobType } from "./types";

/** 화면용 작업 목록. 개인정보·원문이 없는 요약만 돌려준다. */
export type JobRow = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  createdAt: Date;
  runAt: Date;
  finishedAt: Date | null;
  summary: string | null;
  error: string | null;
  assetId: string | null;
  tenantId: string | null;
  /** 실행 시각이 지났는데 1분 넘게 집어 가지 않음 = 작업자가 꺼져 있을 가능성 */
  stalled: boolean;
};

export async function recentJobs(types: readonly JobType[], opts: { tenantId?: string; limit?: number } = {}): Promise<JobRow[]> {
  const rows = await db.job.findMany({
    where: { type: { in: [...types] }, ...(opts.tenantId ? { tenantId: opts.tenantId } : {}) },
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 8,
  });
  return rows.map((j) => {
    const result = (j.result ?? null) as { summary?: string } | null;
    const payload = (j.payload ?? {}) as { assetId?: string };
    return {
      id: j.id,
      type: j.type,
      status: j.status,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      createdAt: j.createdAt,
      runAt: j.runAt,
      finishedAt: j.finishedAt,
      summary: result?.summary ?? null,
      error: j.lastError,
      assetId: payload.assetId ?? null,
      tenantId: j.tenantId,
      stalled: j.status === "queued" && j.runAt.getTime() < Date.now() - 60_000,
    };
  });
}

/** 지금 대기·진행 중인 AI 분해 작업의 파일 id (분해 버튼을 잠근다) */
export async function activeDecomposeAssetIds(): Promise<Set<string>> {
  const rows = await db.job.findMany({ where: { type: "ai.decompose", status: { in: ["queued", "running"] } }, select: { payload: true } });
  return new Set(rows.map((r) => (r.payload as { assetId?: string }).assetId).filter((x): x is string => !!x));
}
