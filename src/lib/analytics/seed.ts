import { prisma } from "../db";
import { collectTenant } from "./collect";
import { createMockFetch } from "./mock";

/**
 * 시연용 가상 데이터 (F3-78). 공식 스키마 모양의 모의 응답을 실제 수집 파이프라인에 통과시키고 source=seed로 표시한다.
 * 고객 데이터가 아니며, 실데이터와 섞이지 않도록 전용 테넌트에만 넣는다.
 */
export const DEMO_NAME = "시연 테넌트 (가상 데이터)";

export async function seedDemo(now = new Date()) {
  let t = await prisma.tenant.findFirst({ where: { name: DEMO_NAME } });
  if (!t) t = await prisma.tenant.create({ data: { name: DEMO_NAME, planTier: "growth", seatCount: 50, claudePlan: "enterprise" } });
  const report = await collectTenant(t.id, { now, source: "seed", fetchImpl: createMockFetch({ now, lagDays: 2 }), maxRpm: 0 });
  return { tenantId: t.id, report };
}

/** 시연 테넌트와 거기 딸린 수집 데이터를 모두 지운다. 다른 테넌트는 건드리지 않는다. */
export async function cleanDemo() {
  const ts = await prisma.tenant.findMany({ where: { name: DEMO_NAME }, select: { id: true } });
  for (const { id } of ts) {
    await prisma.analyticsKey.deleteMany({ where: { tenantId: id } });
    await prisma.analyticsDailySummary.deleteMany({ where: { tenantId: id } });
    await prisma.analyticsUserSpend.deleteMany({ where: { tenantId: id } });
    await prisma.analyticsAdoption.deleteMany({ where: { tenantId: id } });
    await prisma.analyticsGroupName.deleteMany({ where: { tenantId: id } });
    await prisma.usageUpload.deleteMany({ where: { tenantId: id } }); // usage_rows는 cascade
    await prisma.auditEvent.deleteMany({ where: { tenantId: id } });
    await prisma.tenant.delete({ where: { id } }); // analytics_raw는 cascade
  }
  return ts.length;
}
