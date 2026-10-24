import { MONTHLY_KEY, defaultMonthlyLimitMicro, tenantAiMonth } from "../ai/meter";
import { ENGINE_KEY, parseEngineName } from "../answer/registry";
import { db } from "../tenancy";

export { setTenantEngine } from "../answer/registry";

/**
 * 운영자 테넌트 설정 화면(/tenants, S1-3·Q113)의 읽기·쓰기. 호출 컨텍스트는 운영자여야 한다(entitlements는 분류 D: 쓰기 운영자).
 * 설정 변경은 승인 행위라 모두 audit_events(tenant.entitlement)에 남긴다.
 */
export type TenantSetting = {
  id: string; name: string; planTier: string; seatCount: number; claudePlan: string | null; status: string;
  engine: string; engineExplicit: boolean;
  monthlyLimitMicro: number; monthlyLimitExplicit: boolean;
  monthMicro: number; monthCalls: number;
};

export async function listTenantSettings(now = new Date()): Promise<TenantSetting[]> {
  const tenants = await db.tenant.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, planTier: true, seatCount: true, claudePlan: true, status: true } });
  const ents = await db.tenantEntitlement.findMany({ where: { tenantId: { in: tenants.map((t) => t.id) }, key: { in: [ENGINE_KEY, MONTHLY_KEY] } } });
  const out: TenantSetting[] = [];
  for (const t of tenants) {
    const eng = ents.find((e) => e.tenantId === t.id && e.key === ENGINE_KEY);
    const lim = ents.find((e) => e.tenantId === t.id && e.key === MONTHLY_KEY);
    const m = await tenantAiMonth(t.id, now);
    out.push({
      ...t,
      engine: parseEngineName(eng?.valueText), engineExplicit: !!eng,
      monthlyLimitMicro: lim?.valueInt != null ? Number(lim.valueInt) : defaultMonthlyLimitMicro(), monthlyLimitExplicit: !!lim,
      monthMicro: m.micro, monthCalls: m.calls,
    });
  }
  return out;
}

/** AI 월 상한(USD) 변경. 0 이하·비정상 값은 거부. 증액·감액 모두 감사 기록(ADR-010: 증액은 운영자 승인 행위). */
export async function setTenantMonthlyLimitUsd(tenantId: string, usd: number, actor: string): Promise<void> {
  if (!Number.isFinite(usd) || usd <= 0 || usd > 100_000) throw new Error("월 상한은 0보다 크고 100,000 USD 이하의 숫자여야 합니다.");
  const micro = BigInt(Math.round(usd * 1_000_000));
  await db.$transaction(async (tx) => {
    const prev = await tx.tenantEntitlement.findUnique({ where: { tenantId_key: { tenantId, key: MONTHLY_KEY } }, select: { valueInt: true } });
    await tx.tenantEntitlement.upsert({
      where: { tenantId_key: { tenantId, key: MONTHLY_KEY } },
      create: { tenantId, key: MONTHLY_KEY, valueInt: micro, note: `set by ${actor}` },
      update: { valueInt: micro, note: `set by ${actor}`, updatedAt: new Date() },
    });
    await tx.auditEvent.create({ data: { tenantId, action: "tenant.entitlement", targetType: "tenant_entitlement", targetId: tenantId, diff: { key: MONTHLY_KEY, from: prev?.valueInt != null ? Number(prev.valueInt) : null, to: Number(micro), by: actor } } });
  });
}
