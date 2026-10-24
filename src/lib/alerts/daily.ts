import { usageSummary } from "../ai/meter";
import { pendingReconfirmCount } from "../docs/reconfirm";
import { db } from "../tenancy";
import { createAlert } from "./index";

/**
 * 일일 요약 메일 (ADR-007): 작업 실패·수집 실패·재확인 적체·AI 사용량 등 즉시 알릴 정도는 아닌 것을 하루 한 번 모아 보낸다.
 * 본문에는 건수·종류·기간만 쓴다(질문 원문·이메일·키·고객사명 금지). 전역 시스템 컨텍스트에서 실행한다.
 */
const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const KST = 9 * 3600_000;
const kstDay = (d: Date) => new Date(d.getTime() + KST).toISOString().slice(0, 10);

export type DailyFacts = {
  day: string;
  failedJobs: Record<string, number>;
  stalledJobs: number;
  reconfirmPending: number;
  reconfirmOldestDays: number | null;
  unsentAlerts: number;
  /** Q112: 설정된 답변 엔진을 쓸 수 없어 "확인 필요"로만 답한 문의(최근 24시간) */
  engineUnavailable: number;
  aiTodayMicro: number;
  aiDayLimitMicro: number;
  aiNearLimitTenants: number;
  lastPurge: { at: string; counts: Record<string, number> } | null;
};

export async function collectDailyFacts(now = new Date()): Promise<DailyFacts> {
  const since = new Date(now.getTime() - 24 * 3600_000);
  const failed = await db.job.groupBy({ by: ["type"], where: { status: "failed", finishedAt: { gte: since } }, _count: true });
  const stalled = await db.job.count({ where: { status: "queued", runAt: { lt: new Date(now.getTime() - 10 * 60_000) } } });
  const reconfirmPending = await pendingReconfirmCount();
  const oldest = await db.contentReconfirm.findFirst({ where: { status: "pending" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const unsent = await db.alert.count({ where: { sentAt: null } });
  const engineUnavailable = await db.auditEvent.count({ where: { action: "inquiry.engine_unavailable", at: { gte: since } } });
  const ai = await usageSummary(now);
  const purge = await db.auditEvent.findFirst({ where: { action: "retention.purge" }, orderBy: { at: "desc" } });
  return {
    day: kstDay(now),
    failedJobs: Object.fromEntries(failed.map((f) => [f.type, f._count])),
    stalledJobs: stalled,
    reconfirmPending,
    reconfirmOldestDays: oldest ? Math.floor((now.getTime() - oldest.createdAt.getTime()) / 86_400_000) : null,
    unsentAlerts: unsent,
    engineUnavailable,
    aiTodayMicro: ai.today.micro,
    aiDayLimitMicro: ai.today.limitMicro,
    aiNearLimitTenants: ai.tenants.filter((t) => t.limitMicro && t.micro >= t.limitMicro * 0.8).length,
    lastPurge: purge ? { at: purge.at.toISOString(), counts: (purge.diff ?? {}) as Record<string, number> } : null,
  };
}

export function renderDailySummary(f: DailyFacts): { subject: string; body: string; attention: number } {
  const failedTotal = Object.values(f.failedJobs).reduce((a, b) => a + b, 0);
  const attention = failedTotal + (f.stalledJobs > 0 ? 1 : 0) + (f.reconfirmOldestDays !== null && f.reconfirmOldestDays > 3 ? 1 : 0) + (f.aiNearLimitTenants > 0 ? 1 : 0) + (f.unsentAlerts > 0 ? 1 : 0) + (f.engineUnavailable > 0 ? 1 : 0);
  const lines = [
    `claude-nav 일일 요약 (${f.day} KST)`,
    "",
    `■ 작업 실패(최근 24시간): ${failedTotal === 0 ? "없음" : Object.entries(f.failedJobs).map(([t, n]) => `${t} ${n}건`).join(", ")}`,
    `■ 10분 넘게 대기 중인 작업: ${f.stalledJobs}건${f.stalledJobs ? " — 작업자가 멈췄을 수 있습니다(RB-7)" : ""}`,
    `■ 재확인 대기 FAQ: ${f.reconfirmPending}건${f.reconfirmOldestDays !== null ? ` (가장 오래된 것 ${f.reconfirmOldestDays}일)` : ""}${f.reconfirmOldestDays !== null && f.reconfirmOldestDays > 3 ? " — 3영업일 적체 기준을 넘었습니다(RB-8)" : ""}`,
    `■ AI 사용: 오늘 ${usd(f.aiTodayMicro)} / 일 상한 ${usd(f.aiDayLimitMicro)}, 월 상한 80% 이상 테넌트 ${f.aiNearLimitTenants}곳`,
    `■ 보내지 못한 알림: ${f.unsentAlerts}건`,
    `■ 답변 엔진을 쓸 수 없어 "확인 필요"로만 답한 문의(최근 24시간): ${f.engineUnavailable}건${f.engineUnavailable ? " — 테넌트의 answer.engine 설정을 확인하세요(/tenants)" : ""}`,
    `■ 마지막 보존 소거: ${f.lastPurge ? f.lastPurge.at.slice(0, 10) : "아직 없음"}`,
    "",
    "상세는 운영자 콘솔과 RUNBOOK.md를 보세요.",
  ];
  return { subject: `[claude-nav] 일일 요약 ${f.day}${attention ? ` — 확인 필요 ${attention}건` : ""}`, body: lines.join("\n"), attention };
}

/** 일일 요약을 알림 발신함에 넣는다(같은 날 한 번). */
export async function createDailySummary(now = new Date()) {
  const facts = await collectDailyFacts(now);
  const r = renderDailySummary(facts);
  const res = await createAlert({ kind: "daily_summary", severity: "P3", dedupeKey: `daily_summary:${facts.day}`, subject: r.subject, body: r.body });
  return { ...res, attention: r.attention, day: facts.day };
}
