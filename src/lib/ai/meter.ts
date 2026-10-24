import { createAlert } from "../alerts";
import { ctxSystem, db, runAs } from "../tenancy";
import { AiLimitError, type AiPurpose, type AiSource } from "./types";

/**
 * AI 계량·한도 (ADR-010). 전역 파일 장부(옛 data/tmp 아래 JSON)를 대체한다.
 *  - 계량: `ai_usage_daily`에 (테넌트 또는 내부)·일(KST)·모델·용도·출처별로 누적. 금액은 마이크로달러.
 *  - 한도: ① 전체 하루 상한(모든 테넌트 합, AI_DAILY_LIMIT_USD) ② 테넌트 월 상한(`tenant_entitlements`의 ai.monthly_limit_micro_usd, 없으면 AI_DEFAULT_MONTHLY_LIMIT_USD).
 *    닿으면 `AiLimitError` → 호출하지 않고 FAQ 직반환·"확인 필요"로만 동작. 증액은 운영자가 entitlement 행을 바꾸는 승인 행위다.
 *  - 알림(B6가 소비): 80%·100%를 처음 넘을 때 `audit_events`에 ai.limit_warn / ai.limit_reached를 한 번만 남긴다.
 *  - 한도 검사와 기록은 한 트랜잭션이 아니라서 동시 호출이 겹치면 상한을 호출 몇 건만큼 넘을 수 있다(소프트 상한).
 * 전체 합 조회·기록·알림은 호출한 요청의 역할(임직원 등)로는 다른 테넌트 행을 볼 수 없어서, 이 파일 안에서만 전역 시스템 컨텍스트로 실행한다.
 */
const sys = <T>(fn: () => Promise<T>) => runAs(ctxSystem(null, "ai-meter"), fn);

export const MONTHLY_KEY = "ai.monthly_limit_micro_usd";
export const WARN_RATIO = 0.8;
const KST_OFFSET_MS = 9 * 3600_000;
const usdToMicro = (usd: number) => Math.round(usd * 1_000_000);

export const dailyLimitMicro = () => usdToMicro(Number(process.env.AI_DAILY_LIMIT_USD ?? process.env.DAILY_BUDGET_USD ?? 5));
export const defaultMonthlyLimitMicro = () => usdToMicro(Number(process.env.AI_DEFAULT_MONTHLY_LIMIT_USD ?? 50));

/** KST 날짜 'YYYY-MM-DD' */
export const kstDay = (now = new Date()) => new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
export const kstMonthStart = (now = new Date()) => `${kstDay(now).slice(0, 7)}-01`;
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;

async function sumMicro(where: { tenantId?: string | null; from: string; to?: string }): Promise<number> {
  const r = await db.aiUsageDaily.aggregate({
    _sum: { costMicroUsd: true },
    where: { ...(where.tenantId !== undefined ? { tenantId: where.tenantId } : {}), day: { gte: asDate(where.from), ...(where.to ? { lte: asDate(where.to) } : {}) } },
  });
  return Number(r._sum.costMicroUsd ?? BigInt(0));
}

export async function tenantMonthlyLimitMicro(tenantId: string): Promise<number> {
  const e = await db.tenantEntitlement.findUnique({ where: { tenantId_key: { tenantId, key: MONTHLY_KEY } } });
  return e ? Number(e.valueInt) : defaultMonthlyLimitMicro();
}

/** 호출 전 검사. 한도에 닿았으면 AiLimitError. 테넌트가 없는 내부 호출은 전체 하루 상한만 본다. */
export async function assertWithinLimits(tenantId: string | null, now = new Date()): Promise<void> {
  const day = kstDay(now);
  await sys(async () => {
    const today = await sumMicro({ from: day, to: day });
    if (today >= dailyLimitMicro()) throw new AiLimitError("global_day", `일일 비용 상한 ${usd(dailyLimitMicro())}에 도달했습니다 (오늘 ${usd(today)}). 내일 다시 시도하거나 AI_DAILY_LIMIT_USD를 조정하세요.`);
    if (tenantId) {
      const [month, limit] = await Promise.all([sumMicro({ tenantId, from: kstMonthStart(now) }), tenantMonthlyLimitMicro(tenantId)]);
      if (month >= limit) throw new AiLimitError("tenant_month", `이 고객사의 AI 월 상한 ${usd(limit)}에 도달했습니다 (이번 달 ${usd(month)}). FAQ 직반환만 동작합니다. 증액은 운영자 승인이 필요합니다.`);
    }
  });
}

export type RecordInput = { tenantId: string | null; model: string; purpose: AiPurpose; source: AiSource; tokensIn: number; tokensOut: number; costMicro: number; basis: "measured" | "estimate"; now?: Date };

/** 호출 뒤 기록(누적) + 80%·100% 경계를 처음 넘으면 알림 이벤트. */
export async function recordUsage(i: RecordInput): Promise<void> {
  const now = i.now ?? new Date();
  const day = kstDay(now);
  await sys(async () => {
    const beforeToday = await sumMicro({ from: day, to: day });
    const monthFrom = kstMonthStart(now);
    const beforeMonth = i.tenantId ? await sumMicro({ tenantId: i.tenantId, from: monthFrom }) : 0;

    await db.$executeRaw`
      INSERT INTO ai_usage_daily (id, tenant_id, day, model, purpose, source, calls, tokens_in, tokens_out, cost_micro_usd, price_basis)
      VALUES (gen_random_uuid(), ${i.tenantId}::uuid, ${day}::date, ${i.model}, ${i.purpose}, ${i.source}, 1, ${i.tokensIn}, ${i.tokensOut}, ${i.costMicro}, ${i.basis})
      ON CONFLICT ((COALESCE(tenant_id::text, '')), day, model, purpose, source) DO UPDATE SET
        calls = ai_usage_daily.calls + 1,
        tokens_in = ai_usage_daily.tokens_in + EXCLUDED.tokens_in,
        tokens_out = ai_usage_daily.tokens_out + EXCLUDED.tokens_out,
        cost_micro_usd = ai_usage_daily.cost_micro_usd + EXCLUDED.cost_micro_usd,
        price_basis = CASE WHEN ai_usage_daily.price_basis = 'estimate' OR EXCLUDED.price_basis = 'estimate' THEN 'estimate' ELSE 'measured' END,
        updated_at = timezone('utc', now())`;

    await crossing({ scope: "global_day", period: day, tenantId: null, before: beforeToday, after: beforeToday + i.costMicro, limit: dailyLimitMicro() });
    if (i.tenantId) await crossing({ scope: "tenant_month", period: monthFrom.slice(0, 7), tenantId: i.tenantId, before: beforeMonth, after: beforeMonth + i.costMicro, limit: await tenantMonthlyLimitMicro(i.tenantId) });
  });
}

/** 경계(80%, 100%)를 이번 호출로 처음 넘었으면 감사 이벤트를 한 번만 남긴다(B6 알림이 소비). */
async function crossing(o: { scope: string; period: string; tenantId: string | null; before: number; after: number; limit: number }) {
  for (const [ratio, action] of [[WARN_RATIO, "ai.limit_warn"], [1, "ai.limit_reached"]] as const) {
    const line = o.limit * ratio;
    if (o.before < line && o.after >= line) {
      const targetId = `${o.scope}:${o.tenantId ?? "all"}:${o.period}`;
      const exists = await db.auditEvent.findFirst({ where: { action, targetType: "ai_limit", targetId }, select: { id: true } });
      if (!exists) {
        await db.auditEvent.create({ data: { tenantId: o.tenantId, action, targetType: "ai_limit", targetId, diff: { scope: o.scope, period: o.period, usedMicroUsd: o.after, limitMicroUsd: o.limit } } });
        // ADR-007: AI 일 상한(전체) 80%·100% 도달만 즉시 알림(P1). 테넌트 월 상한은 일일 요약에 담긴다
        if (o.scope === "global_day") {
          const reached = action === "ai.limit_reached";
          await createAlert({
            kind: action,
            severity: "P1",
            dedupeKey: `${action}:${targetId}`,
            subject: `[P1] AI 일 상한 ${reached ? "도달" : "80% 도달"} (${o.period})`,
            body: `전체 AI 사용이 하루 상한의 ${reached ? "100%에 도달해 AI 호출이 멈췄습니다" : "80%에 도달했습니다"}.\n사용 ${(o.after / 1_000_000).toFixed(2)} / 상한 ${(o.limit / 1_000_000).toFixed(2)} USD (KST ${o.period}).\n대응: RUNBOOK RB-6.`,
          });
        }
      }
    }
  }
}

export type UsageSummary = {
  day: string;
  today: { micro: number; calls: number; tokensIn: number; tokensOut: number; limitMicro: number; estimate: boolean };
  tenants: { tenantId: string | null; name: string; calls: number; tokensIn: number; tokensOut: number; micro: number; limitMicro: number | null; estimate: boolean }[];
};

/** 운영자 화면용 요약: 오늘 전체와 이번 달 테넌트별. 호출한 컨텍스트(운영자)의 권한으로 읽는다. */
export async function usageSummary(now = new Date()): Promise<UsageSummary> {
  const day = kstDay(now);
  const [todayRows, monthRows, tenants] = await Promise.all([
    db.aiUsageDaily.findMany({ where: { day: asDate(day) } }),
    db.aiUsageDaily.findMany({ where: { day: { gte: asDate(kstMonthStart(now)) } } }),
    db.tenant.findMany({ select: { id: true, name: true } }),
  ]);
  const sum = (rows: typeof todayRows) => ({
    micro: rows.reduce((a, r) => a + Number(r.costMicroUsd), 0),
    calls: rows.reduce((a, r) => a + r.calls, 0),
    tokensIn: rows.reduce((a, r) => a + Number(r.tokensIn), 0),
    tokensOut: rows.reduce((a, r) => a + Number(r.tokensOut), 0),
    estimate: rows.some((r) => r.priceBasis === "estimate"),
  });
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const ids = [...new Set(monthRows.map((r) => r.tenantId))];
  const out = [];
  for (const id of ids) {
    const rows = monthRows.filter((r) => r.tenantId === id);
    out.push({ tenantId: id, name: id ? (names.get(id) ?? id.slice(0, 8)) : "내부(운영자)", ...sum(rows), limitMicro: id ? await tenantMonthlyLimitMicro(id) : null });
  }
  out.sort((a, b) => b.micro - a.micro);
  return { day, today: { ...sum(todayRows), limitMicro: dailyLimitMicro() }, tenants: out };
}

/** 고객 화면용: 이 테넌트의 이번 달(KST) AI 호출 수·비용과 월 상한. 호출한 컨텍스트(임직원·관리자)의 권한으로 자기 테넌트 행만 읽는다. */
export async function tenantAiMonth(tenantId: string, now = new Date()): Promise<{ calls: number; micro: number; limitMicro: number }> {
  const rows = await db.aiUsageDaily.findMany({ where: { tenantId, day: { gte: asDate(kstMonthStart(now)) } }, select: { calls: true, costMicroUsd: true } });
  return { calls: rows.reduce((a, r) => a + r.calls, 0), micro: rows.reduce((a, r) => a + Number(r.costMicroUsd), 0), limitMicro: await tenantMonthlyLimitMicro(tenantId) };
}

