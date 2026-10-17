import { prisma } from "../db";
import { addDays, centsToUsdNumber, groupLabel, maskEmail, seatMetrics, utcDay } from "./calc";

/** /usage 화면용 조회 (F3-70~72). 모든 질의에 tenant_id를 붙인다. 값이 없으면 null/빈 배열로 두고 화면이 "집계 대기"를 보인다 (P5). */

export type UsageView = {
  tenant: { id: string; name: string; seatCount: number; claudePlan: string | null; retentionMonths: number };
  key: { status: string; last4: string | null; lastCollectedAt: string | null; failCount: number; lastError: string | null } | null;
  isSeed: boolean;
  hasData: boolean;
  seat: { day: string; assigned: number | null; mau: number; dau: number; wau: number; pending: number | null; utilization: number | null; unused: number | null; provisional: boolean } | null;
  activity: { day: string; dau: number; mau: number; provisional: boolean }[];
  monthly: { month: string; usd: number; listUsd: number | null; inputTokens: number; outputTokens: number; provisional: boolean }[];
  daily: { day: string; usd: number; provisional: boolean }[];
  byGroup: { id: string | null; label: string; usd: number; tokens: number }[];
  byModel: { model: string; usd: number }[];
  topSpenders: { period: string; email: string; usd: number; tokens: number; provisional: boolean }[];
  adoption: Record<"project" | "skill" | "connector", { key: string; name: string; users: number; activity: number | null }[]>;
  adoptionDay: string | null;
  truncated: boolean;
  groupIds: { id: string; label: string; custom: boolean }[];
};

type MonthRow = { m: string; cost: string | null; list: string | null; tin: bigint | null; tout: bigint | null; prov: boolean };
type DayRow = { d: Date; cost: string | null; prov: boolean };
type GroupRow = { g: string | null; cost: string | null; tok: bigint | null };
type ModelRow = { model: string | null; cost: string | null };

export async function loadUsage(tenantId: string, now = new Date()): Promise<UsageView> {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const key = await prisma.analyticsKey.findUnique({ where: { tenantId } });
  const since30 = addDays(new Date(`${utcDay(now)}T00:00:00Z`), -30);
  const since40 = addDays(new Date(`${utcDay(now)}T00:00:00Z`), -40);

  const [uploads, summaries, monthly, daily, byGroup, byModel, names, truncatedRaw] = await Promise.all([
    prisma.usageUpload.findMany({ where: { tenantId }, select: { source: true } }),
    prisma.analyticsDailySummary.findMany({ where: { tenantId }, orderBy: { day: "desc" }, take: 60 }),
    prisma.$queryRaw<MonthRow[]>`
      SELECT to_char(r.date, 'YYYY-MM') AS m, sum(r.cost_cents)::text AS cost, sum(r.list_cost_cents)::text AS list,
             sum(r.input_tokens) AS tin, sum(r.output_tokens) AS tout, bool_or(r.provisional) AS prov
      FROM usage_rows r JOIN usage_uploads u ON u.id = r.upload_id WHERE u.tenant_id = ${tenantId}::uuid
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<DayRow[]>`
      SELECT r.date AS d, sum(r.cost_cents)::text AS cost, bool_or(r.provisional) AS prov
      FROM usage_rows r JOIN usage_uploads u ON u.id = r.upload_id WHERE u.tenant_id = ${tenantId}::uuid AND r.date >= ${since40}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<GroupRow[]>`
      SELECT r.dept AS g, sum(r.cost_cents)::text AS cost, sum(coalesce(r.input_tokens,0) + coalesce(r.output_tokens,0)) AS tok
      FROM usage_rows r JOIN usage_uploads u ON u.id = r.upload_id WHERE u.tenant_id = ${tenantId}::uuid AND r.date >= ${since30}
      GROUP BY 1 ORDER BY sum(r.cost_cents) DESC NULLS LAST`,
    prisma.$queryRaw<ModelRow[]>`
      SELECT r.model, sum(r.cost_cents)::text AS cost
      FROM usage_rows r JOIN usage_uploads u ON u.id = r.upload_id WHERE u.tenant_id = ${tenantId}::uuid AND r.date >= ${since30}
      GROUP BY 1 ORDER BY sum(r.cost_cents) DESC NULLS LAST`,
    prisma.analyticsGroupName.findMany({ where: { tenantId } }),
    prisma.analyticsRaw.count({ where: { tenantId, endpoint: "cost_report", body: { path: ["truncated"], equals: true } } }),
  ]);

  const nameMap = new Map(names.map((n) => [n.rbacGroupId, n.displayName]));
  const latest = summaries[0];
  const seatM = latest ? seatMetrics({ assignedSeats: latest.assignedSeats, mau: latest.mau, monthlyAdoption: latest.monthlyAdoption, pendingInvites: latest.pendingInvites }) : null;

  // 상위 지출자: 가장 최근 달 우선, 없으면 그 전 달
  const periods = await prisma.analyticsUserSpend.findMany({ where: { tenantId }, select: { period: true }, distinct: ["period"], orderBy: { period: "desc" }, take: 2 });
  const spenders = periods.length ? await prisma.analyticsUserSpend.findMany({ where: { tenantId, period: periods[0].period }, orderBy: { amountCents: "desc" }, take: 10 }) : [];

  // 채택 현황: 종류별로 가장 최근 롤업일
  const adoption: UsageView["adoption"] = { project: [], skill: [], connector: [] };
  let adoptionDay = null as string | null;
  for (const kind of ["project", "skill", "connector"] as const) {
    const d = await prisma.analyticsAdoption.findFirst({ where: { tenantId, kind }, orderBy: { day: "desc" }, select: { day: true } });
    if (!d) continue;
    adoptionDay = adoptionDay && adoptionDay > utcDay(d.day) ? adoptionDay : utcDay(d.day);
    const rows = await prisma.analyticsAdoption.findMany({ where: { tenantId, kind, day: d.day }, orderBy: { distinctUsers: "desc" }, take: 8 });
    adoption[kind] = rows.map((r) => ({ key: r.key, name: r.name, users: r.distinctUsers, activity: r.activityCount }));
  }

  const groupIds = [...new Set(byGroup.map((g) => g.g).filter((x): x is string => !!x))];
  return {
    tenant: { id: tenant.id, name: tenant.name, seatCount: tenant.seatCount, claudePlan: tenant.claudePlan, retentionMonths: tenant.retentionMonths },
    key: key ? { status: key.status, last4: key.last4, lastCollectedAt: key.lastCollectedAt?.toISOString() ?? null, failCount: key.failCount, lastError: key.lastError } : null,
    isSeed: uploads.length > 0 && uploads.every((u) => u.source === "seed"),
    hasData: uploads.length > 0 || summaries.length > 0,
    seat: latest && seatM ? { day: utcDay(latest.day), assigned: latest.assignedSeats, mau: latest.mau, dau: latest.dau, wau: latest.wau, pending: latest.pendingInvites, utilization: seatM.utilization, unused: seatM.unused, provisional: latest.provisional } : null,
    activity: summaries.slice().reverse().map((s) => ({ day: utcDay(s.day), dau: s.dau, mau: s.mau, provisional: s.provisional })),
    monthly: monthly.map((m) => ({ month: m.m, usd: centsToUsdNumber(m.cost), listUsd: m.list ? centsToUsdNumber(m.list) : null, inputTokens: Number(m.tin ?? 0), outputTokens: Number(m.tout ?? 0), provisional: m.prov })),
    daily: daily.map((d) => ({ day: utcDay(d.d), usd: centsToUsdNumber(d.cost), provisional: d.prov })),
    byGroup: byGroup.map((g) => ({ id: g.g, label: groupLabel(g.g, nameMap), usd: centsToUsdNumber(g.cost), tokens: Number(g.tok ?? 0) })),
    byModel: byModel.map((m) => ({ model: m.model ?? "미상", usd: centsToUsdNumber(m.cost) })),
    topSpenders: spenders.map((s) => ({ period: s.period, email: s.email ? `${maskEmail(s.email)} · ${s.userId.slice(-4)}` : `사용자 ${s.userId.slice(-4)}`, usd: centsToUsdNumber(s.amountCents.toString()), tokens: Number(s.totalTokens ?? 0), provisional: s.provisional })),
    adoption,
    adoptionDay,
    truncated: truncatedRaw > 0,
    groupIds: groupIds.map((id) => ({ id, label: groupLabel(id, nameMap), custom: nameMap.has(id) })),
  };
}
