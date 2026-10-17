import { createHash } from "node:crypto";
import { prisma } from "../db";
import { AnalyticsClient, ApiError, AuthError, type AnalyticsFetch } from "./client";
import { addDays, isActivityProvisional, isCostProvisional, isPeriodExpired, monthKey, splitWindows, utcDay } from "./calc";
import { loadKey } from "./keys";

/**
 * 하루 1회 수집 (F3-66·67·77). 섹션마다 따로 실행하고, 한 섹션이 실패해도 나머지는 계속한다.
 * 401·403은 키를 "확인 필요"로 표시하고 멈춘다. 연속 3회 실패하면 다음 실행부터 건너뛴다(force가 재시도).
 */

export const MAX_FAILS = 3;
export const ACTIVITY_DAYS = 7; // 활동 지표 재수집 구간
export const COST_DAYS = 40; // 비용·토큰 재수집 구간
export const ADOPTION_WINDOW_DAYS = 30;
export const GROUP_BY = ["rbac_group_id", "model", "product"];
export const GROUP_CAP = 100; // 버킷당 상위 100그룹까지만 온다 (공식 문서)

export type Section = { ok: boolean; rows?: number; note?: string };
export type CollectReport = {
  tenantId: string;
  source: "api" | "seed";
  skipped?: string;
  authFailed?: boolean;
  sections: Record<string, Section>;
  truncated: boolean;
  calls: number;
};

export type CollectOptions = {
  now?: Date;
  source?: "api" | "seed";
  force?: boolean;
  client?: AnalyticsClient;
  fetchImpl?: AnalyticsFetch;
  maxRpm?: number;
  sleep?: (ms: number) => Promise<void>;
};

const startOfDay = (d: Date) => new Date(`${utcDay(d)}T00:00:00Z`);
const dayOf = (iso: string) => iso.slice(0, 10);
const stable = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
const hashOf = (v: unknown) => createHash("sha256").update(stable(v)).digest("hex");

/** 원본 저장 전에 개인 식별 정보를 지운다 (F3-76·80③): 프로젝트 행의 created_by·user_id. */
export function sanitizeRaw(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => {
    const { created_by: _c, user_id: _u, ...rest } = r;
    void _c; void _u;
    return rest;
  });
}

async function upsertRaw(tenantId: string, endpoint: string, day: string, paramsKey: string, body: unknown, provisional: boolean, source: string) {
  const bodyHash = hashOf(body);
  const key = { tenantId_endpoint_day_paramsKey: { tenantId, endpoint, day: new Date(`${day}T00:00:00Z`), paramsKey } };
  const prev = await prisma.analyticsRaw.findUnique({ where: key });
  if (!prev) {
    await prisma.analyticsRaw.create({ data: { tenantId, endpoint, day: new Date(`${day}T00:00:00Z`), paramsKey, body: body as object, bodyHash, provisional, source } });
  } else if (prev.bodyHash === bodyHash) {
    await prisma.analyticsRaw.update({ where: key, data: { provisional, fetchedAt: new Date() } });
  } else {
    // 정정된 값: 덮어쓰고 이전 해시를 남긴다
    await prisma.analyticsRaw.update({ where: key, data: { body: body as object, bodyHash, prevHash: prev.bodyHash, provisional, fetchedAt: new Date(), source } });
  }
}

/** 400이 "아직 없는 날짜"이면 응답이 알려 주는 최신 가능일까지로 줄여 한 번 더 시도한다 (F3-77). */
async function withLatestRetry<T>(endExclusive: string, fn: (endExclusive: string) => Promise<T>): Promise<T> {
  try {
    return await fn(endExclusive);
  } catch (e) {
    if (e instanceof ApiError && e.status === 400 && e.latestAvailable) {
      const shrunk = utcDay(addDays(new Date(`${e.latestAvailable}T00:00:00Z`), 1));
      if (shrunk < endExclusive) return await fn(shrunk);
    }
    throw e;
  }
}

export async function collectTenant(tenantId: string, opts: CollectOptions = {}): Promise<CollectReport> {
  const now = opts.now ?? new Date();
  const source = opts.source ?? "api";
  const report: CollectReport = { tenantId, source, sections: {}, truncated: false, calls: 0 };
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });

  let client = opts.client;
  if (!client) {
    if (source === "seed") {
      client = new AnalyticsClient({ apiKey: "seed", fetchImpl: opts.fetchImpl, maxRpm: opts.maxRpm ?? 0, sleep: opts.sleep });
    } else {
      const k = await prisma.analyticsKey.findUnique({ where: { tenantId } });
      if (!k || k.status === "revoked") return { ...report, skipped: "키가 등록되어 있지 않습니다." };
      if (k.status === "invalid" && !opts.force) return { ...report, skipped: "키 확인 필요 — 새 키를 등록하세요." };
      if (k.failCount >= MAX_FAILS && !opts.force) return { ...report, skipped: `연속 ${k.failCount}회 실패로 건너뜁니다. "지금 수집"으로 재시도하세요.` };
      const secret = loadKey(tenantId);
      if (!secret) return { ...report, skipped: "키 파일이나 환경 변수를 찾지 못했습니다. 키를 다시 등록하세요." };
      client = new AnalyticsClient({ apiKey: secret, fetchImpl: opts.fetchImpl, maxRpm: opts.maxRpm, sleep: opts.sleep });
    }
  }
  const c = client;
  const today = utcDay(now);

  const run = async (name: string, fn: () => Promise<Omit<Section, "ok">>) => {
    try {
      report.sections[name] = { ok: true, ...(await fn()) };
    } catch (e) {
      if (e instanceof AuthError) throw e;
      report.sections[name] = { ok: false, note: e instanceof Error ? e.message.slice(0, 200) : String(e) };
    }
  };

  try {
    await run("summaries", () => collectSummaries(c, tenantId, today, now, source));
    await run("cost_usage", () => collectCostUsage(c, tenantId, now, source, report, tenant.id));
    await run("user_spend", () => collectUserSpend(c, tenantId, now, source));
    await run("adoption", () => collectAdoption(c, tenantId, today, source));
    await purgeExpiredPersonalData(tenantId, tenant.retentionMonths, now);
  } catch (e) {
    if (e instanceof AuthError) {
      report.authFailed = true;
      if (source === "api") await prisma.analyticsKey.updateMany({ where: { tenantId }, data: { status: "invalid", lastError: `HTTP ${e.status}: 키가 거부되었습니다`, failCount: { increment: 1 } } });
      report.calls = c.calls;
      return report;
    }
    throw e;
  }

  report.calls = c.calls;
  const anyOk = Object.values(report.sections).some((s) => s.ok);
  if (source === "api") {
    if (anyOk) await prisma.analyticsKey.updateMany({ where: { tenantId }, data: { status: "active", failCount: 0, lastError: null, lastCollectedAt: now, lastUsedAt: now } });
    else {
      const note = Object.values(report.sections).map((s) => s.note).filter(Boolean).join(" / ").slice(0, 300);
      await prisma.analyticsKey.updateMany({ where: { tenantId }, data: { failCount: { increment: 1 }, lastError: note } });
    }
  }
  await prisma.auditEvent.create({ data: { tenantId, action: "analytics.collect", targetType: "tenant", targetId: tenantId, diff: { source, calls: report.calls, sections: Object.fromEntries(Object.entries(report.sections).map(([k, v]) => [k, v.ok])) } } });
  return report;
}

// ───────── 섹션: 활동 요약 ─────────

type SummaryDay = Record<string, unknown> & { starting_at: string };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function collectSummaries(c: AnalyticsClient, tenantId: string, today: string, now: Date, source: string): Promise<Omit<Section, "ok">> {
  const start = utcDay(addDays(new Date(`${today}T00:00:00Z`), -ACTIVITY_DAYS));
  const res = await withLatestRetry(today, (end) => c.get<{ data: SummaryDay[] }>("/summaries", { starting_date: start, ending_date: end }));
  let n = 0;
  for (const s of res.data ?? []) {
    const day = dayOf(s.starting_at);
    const prov = isActivityProvisional(day, now);
    const byProduct: Record<string, { dau: number | null; wau: number | null; mau: number | null }> = {};
    for (const p of ["chat", "claude_code", "cowork", "chat_cowork_unified", "office_agent", "claude_design", "science"]) {
      const d = num(s[`${p}_daily_active_user_count`]);
      if (d !== null || num(s[`${p}_monthly_active_user_count`]) !== null) byProduct[p] = { dau: d, wau: num(s[`${p}_weekly_active_user_count`]), mau: num(s[`${p}_monthly_active_user_count`]) };
    }
    const data = {
      assignedSeats: num(s.assigned_seat_count), pendingInvites: num(s.pending_invite_count),
      dau: num(s.daily_active_user_count) ?? 0, wau: num(s.weekly_active_user_count) ?? 0, mau: num(s.monthly_active_user_count) ?? 0,
      dailyAdoption: num(s.daily_adoption_rate), monthlyAdoption: num(s.monthly_adoption_rate),
      byProduct: byProduct as object, provisional: prov, source,
    };
    const dayDate = new Date(`${day}T00:00:00Z`);
    await prisma.analyticsDailySummary.upsert({ where: { tenantId_day: { tenantId, day: dayDate } }, update: data, create: { tenantId, day: dayDate, ...data } });
    await upsertRaw(tenantId, "summaries", day, "", s, prov, source);
    n++;
  }
  return { rows: n };
}

// ───────── 섹션: 비용·토큰 ─────────

type Bucket<R> = { starting_at: string; results: R[] };
type CostRes = { amount?: string; list_amount?: string; rbac_group_id?: string | null; model?: string | null; product?: string | null; requests?: number | null };
type UsageRes = { uncached_input_tokens?: number; cache_read_input_tokens?: number; cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number }; output_tokens?: number; rbac_group_id?: string | null; model?: string | null; product?: string | null; requests?: number | null };

type Merged = { day: string; group: string | null; product: string | null; model: string | null; amount: number; amountStr: string; list: string | null; requests: number | null; inTok: number; outTok: number; prov: boolean };
const dec = (a: string | undefined, b: string | undefined) => (a === undefined ? b : b === undefined ? a : String(Number(a) + Number(b)));

async function ensureUpload(tenantId: string, source: string, start: Date, end: Date, refreshedAt: Date | null) {
  const enumSource = source === "seed" ? "seed" : "analytics_api";
  const found = await prisma.usageUpload.findFirst({ where: { tenantId, source: enumSource, schemaVersion: "analytics-v1" } });
  if (found) {
    return prisma.usageUpload.update({ where: { id: found.id }, data: { periodStart: found.periodStart < start ? found.periodStart : start, periodEnd: found.periodEnd > end ? found.periodEnd : end, refreshedAt: refreshedAt ?? found.refreshedAt } });
  }
  return prisma.usageUpload.create({ data: { tenantId, source: enumSource, schemaVersion: "analytics-v1", periodStart: start, periodEnd: end, refreshedAt } });
}

async function collectCostUsage(c: AnalyticsClient, tenantId: string, now: Date, source: string, report: CollectReport, _t: string): Promise<Omit<Section, "ok">> {
  void _t;
  const start = startOfDay(addDays(now, -COST_DAYS));
  const merged = new Map<string, Merged>();
  const key = (day: string, g: unknown, p: unknown, m: unknown) => `${day}|${g ?? ""}|${p ?? ""}|${m ?? ""}`;
  let refreshedAt: Date | null = null;
  let truncated = false;

  for (const w of splitWindows(start, now)) {
    const params = { starting_at: w.start.toISOString(), ending_at: w.end.toISOString(), bucket_width: "1d", group_by: GROUP_BY, limit: 31 };
    const cost = await c.list<Bucket<CostRes>>("/cost_report", params);
    const usage = await c.list<Bucket<UsageRes>>("/usage_report", params);
    const ref = cost.refreshedAt ? new Date(cost.refreshedAt) : null;
    if (ref && (!refreshedAt || ref > refreshedAt)) refreshedAt = ref;

    for (const b of cost.rows) {
      const day = dayOf(b.starting_at);
      const prov = isCostProvisional(day, ref, now);
      if (b.results.length >= GROUP_CAP) truncated = true;
      await upsertRaw(tenantId, "cost_report", day, `g=${GROUP_BY.join(",")}`, { results: b.results, truncated: b.results.length >= GROUP_CAP }, prov, source);
      for (const r of b.results) {
        const k = key(day, r.rbac_group_id, r.product, r.model);
        const m = merged.get(k) ?? { day, group: r.rbac_group_id ?? null, product: r.product ?? null, model: r.model ?? null, amount: 0, amountStr: "0", list: null, requests: null, inTok: 0, outTok: 0, prov };
        m.amountStr = dec(m.amountStr, r.amount) ?? "0";
        m.amount = Number(m.amountStr);
        m.list = dec(m.list ?? undefined, r.list_amount) ?? null;
        m.requests = (m.requests ?? 0) + (r.requests ?? 0);
        merged.set(k, m);
      }
    }
    for (const b of usage.rows) {
      const day = dayOf(b.starting_at);
      const prov = isCostProvisional(day, usage.refreshedAt ? new Date(usage.refreshedAt) : ref, now);
      if (b.results.length >= GROUP_CAP) truncated = true;
      await upsertRaw(tenantId, "usage_report", day, `g=${GROUP_BY.join(",")}`, { results: b.results, truncated: b.results.length >= GROUP_CAP }, prov, source);
      for (const r of b.results) {
        const k = key(day, r.rbac_group_id, r.product, r.model);
        const m = merged.get(k) ?? { day, group: r.rbac_group_id ?? null, product: r.product ?? null, model: r.model ?? null, amount: 0, amountStr: "0", list: null, requests: null, inTok: 0, outTok: 0, prov };
        // 입력 토큰 = 캐시 미사용 + 캐시 읽기 + 캐시 쓰기 (F3-80⑤)
        m.inTok += (r.uncached_input_tokens ?? 0) + (r.cache_read_input_tokens ?? 0) + (r.cache_creation?.ephemeral_5m_input_tokens ?? 0) + (r.cache_creation?.ephemeral_1h_input_tokens ?? 0);
        m.outTok += r.output_tokens ?? 0;
        if (m.requests === null) m.requests = r.requests ?? null;
        merged.set(k, m);
      }
    }
  }
  report.truncated = truncated;

  const days = [...new Set([...merged.values()].map((m) => m.day))].sort();
  if (!days.length) return { rows: 0, note: "수집된 비용·토큰 행이 없습니다" };
  const first = new Date(`${days[0]}T00:00:00Z`);
  const last = new Date(`${days[days.length - 1]}T00:00:00Z`);
  const up = await ensureUpload(tenantId, source, first, last, refreshedAt);
  await prisma.$transaction(async (tx) => {
    await tx.usageRow.deleteMany({ where: { uploadId: up.id, date: { gte: first, lte: last } } });
    await tx.usageRow.createMany({
      data: [...merged.values()].map((m) => ({
        uploadId: up.id, date: new Date(`${m.day}T00:00:00Z`), dept: m.group, product: m.product, model: m.model,
        inputTokens: BigInt(m.inTok), outputTokens: BigInt(m.outTok), costCents: m.amountStr, listCostCents: m.list, requests: m.requests, provisional: m.prov,
      })),
    });
  });
  return { rows: merged.size, note: truncated ? "그룹 분해가 상위 100개에서 잘렸습니다(일부 생략)" : undefined };
}

// ───────── 섹션: 사용자별 월 합산 ─────────

type Actor = { user_id: string; email?: string | null; email_address?: string | null; name?: string | null; deleted?: boolean };
type UserCost = { actor: Actor; amount?: string; list_amount?: string; requests?: number | null };
type UserUsage = { actor: Actor; total_tokens?: number; requests?: number | null };

async function collectUserSpend(c: AnalyticsClient, tenantId: string, now: Date, source: string): Promise<Omit<Section, "ok">> {
  const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  let n = 0;
  for (const m0 of [prevMonth, thisMonth]) {
    const next = new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() + 1, 1));
    const end = new Date(Math.min(next.getTime(), now.getTime()));
    const params = { starting_at: m0.toISOString(), ending_at: end.toISOString(), limit: 1000 };
    const cost = await c.list<UserCost>("/user_cost_report", params);
    const usage = await c.list<UserUsage>("/user_usage_report", params);
    const byUser = new Map<string, { actor: Actor; amount: string; list: string | undefined; requests: number; tokens: number }>();
    for (const r of cost.rows) {
      const cur = byUser.get(r.actor.user_id) ?? { actor: r.actor, amount: "0", list: undefined, requests: 0, tokens: 0 };
      cur.amount = dec(cur.amount, r.amount) ?? "0";
      cur.list = dec(cur.list, r.list_amount);
      cur.requests += r.requests ?? 0;
      byUser.set(r.actor.user_id, cur);
    }
    for (const r of usage.rows) {
      const cur = byUser.get(r.actor.user_id) ?? { actor: r.actor, amount: "0", list: undefined, requests: 0, tokens: 0 };
      cur.tokens += r.total_tokens ?? 0;
      byUser.set(r.actor.user_id, cur);
    }
    const period = monthKey(m0);
    const prov = isCostProvisional(`${period}-28`, cost.refreshedAt ? new Date(cost.refreshedAt) : null, now) || now.getTime() < next.getTime() + 7 * 86_400_000;
    for (const [userId, u] of byUser) {
      const data = { email: u.actor.email ?? u.actor.email_address ?? null, name: u.actor.name ?? null, deleted: !!u.actor.deleted, amountCents: u.amount, listCents: u.list ?? null, requests: u.requests, totalTokens: BigInt(u.tokens), provisional: prov, source };
      await prisma.analyticsUserSpend.upsert({ where: { tenantId_period_userId: { tenantId, period, userId } }, update: data, create: { tenantId, period, userId, ...data } });
      n++;
    }
  }
  return { rows: n };
}

// ───────── 섹션: 프로젝트·Skill·커넥터 채택 ─────────

type Adopt = Record<string, unknown> & { distinct_user_count?: number; rbac_group_id?: string | null; rbac_group_name?: string | null };

async function collectAdoption(c: AnalyticsClient, tenantId: string, today: string, source: string): Promise<Omit<Section, "ok">> {
  const start = utcDay(addDays(new Date(`${today}T00:00:00Z`), -ADOPTION_WINDOW_DAYS));
  const kinds: { kind: string; path: string; id: string; name: (r: Adopt) => string; activity: (r: Adopt) => number | null }[] = [
    { kind: "project", path: "/apps/chat/projects", id: "project_id", name: (r) => String(r.project_name ?? r.project_id), activity: (r) => num(r.message_count) },
    { kind: "skill", path: "/skills", id: "skill_name", name: (r) => String(r.skill_display_name ?? r.skill_name), activity: (r) => num(r.invocation_count) },
    { kind: "connector", path: "/connectors", id: "connector_name", name: (r) => String(r.connector_display_name ?? r.connector_name), activity: (r) => (num(r.read_call_count) ?? 0) + (num(r.write_call_count) ?? 0) },
  ];
  let n = 0;
  for (const k of kinds) {
    // 롤업 구간의 끝날(포함)을 행의 day로 쓴다. 최신 가능일이 더 이르면 그날로 줄인다.
    let endUsed = today;
    const res = await withLatestRetry(today, async (end) => {
      endUsed = end;
      return c.list<Adopt>(k.path, { starting_date: start, ending_date: end, limit: 1000 });
    });
    const day = utcDay(addDays(new Date(`${endUsed}T00:00:00Z`), -1));
    const dayDate = new Date(`${day}T00:00:00Z`);
    await upsertRaw(tenantId, `adoption_${k.kind}`, day, `w=${ADOPTION_WINDOW_DAYS}`, { rows: sanitizeRaw(res.rows) }, false, source);
    await prisma.$transaction(async (tx) => {
      await tx.analyticsAdoption.deleteMany({ where: { tenantId, day: dayDate, kind: k.kind } });
      const rows = res.rows.map((r) => ({ tenantId, day: dayDate, kind: k.kind, key: String(r[k.id]), name: k.name(r), windowDays: ADOPTION_WINDOW_DAYS, distinctUsers: Number(r.distinct_user_count ?? 0), activityCount: k.activity(r), source }));
      const seen = new Set<string>();
      await tx.analyticsAdoption.createMany({ data: rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true))) });
    });
    // 응답에 그룹 이름이 있으면 채운다. 운영자가 직접 정한 이름은 덮어쓰지 않는다 (F3-73)
    for (const r of res.rows) {
      if (r.rbac_group_id && r.rbac_group_name) {
        const gk = { tenantId_rbacGroupId: { tenantId, rbacGroupId: r.rbac_group_id } };
        const ex = await prisma.analyticsGroupName.findUnique({ where: gk });
        if (!ex) await prisma.analyticsGroupName.create({ data: { tenantId, rbacGroupId: r.rbac_group_id, displayName: r.rbac_group_name, source: "api" } });
        else if (ex.source === "api" && ex.displayName !== r.rbac_group_name) await prisma.analyticsGroupName.update({ where: gk, data: { displayName: r.rbac_group_name } });
      }
    }
    n += res.rows.length;
  }
  return { rows: n };
}

// ───────── 개인정보 보존 (F3-76) ─────────

/** 보존 기간을 넘긴 달의 사용자별 행에서 이메일·이름만 지운다. 금액·토큰 집계는 남긴다. */
export async function purgeExpiredPersonalData(tenantId: string, retentionMonths: number, now: Date): Promise<number> {
  const periods = await prisma.analyticsUserSpend.findMany({ where: { tenantId, OR: [{ email: { not: null } }, { name: { not: null } }] }, select: { period: true }, distinct: ["period"] });
  const expired = periods.map((p) => p.period).filter((p) => isPeriodExpired(p, retentionMonths, now));
  if (!expired.length) return 0;
  const r = await prisma.analyticsUserSpend.updateMany({ where: { tenantId, period: { in: expired } }, data: { email: null, name: null } });
  return r.count;
}
