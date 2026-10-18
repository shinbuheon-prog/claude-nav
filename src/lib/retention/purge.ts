import { purgeExpiredPersonalData } from "../analytics/collect";
import { log } from "../log";
import { db } from "../tenancy";

/**
 * 보존 만료 소거 (ADR-011, 작업 `retention.purge`, 주 1회). 전역 시스템 컨텍스트에서 실행한다(모든 테넌트).
 * 기본 보존표(테넌트의 `retention_months`로 조정): 문의 질문·답 13개월, 사용자별 비용 이메일·이름 13개월, 감사 로그 36개월,
 * 끝난 작업 기록 90일, 보낸 알림 12개월. 업로드 원본은 계약 종료 후 30일(오프보딩 삭제가 지운다).
 * 결과 건수만 감사 이벤트(`retention.purge`)로 남기고 내용은 남기지 않는다. `dryRun`이면 세기만 한다.
 */
export const DEFAULT_RETENTION_MONTHS = 13;
export const AUDIT_RETENTION_MONTHS = 36;
export const JOB_RETENTION_DAYS = 90;
export const ALERT_RETENTION_MONTHS = 12;

export function monthsAgo(now: Date, months: number): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}
export const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

export type PurgeCounts = {
  inquiries: number;
  personalUsagePeriods: number;
  auditEvents: number;
  jobs: number;
  alerts: number;
};

export async function purgeExpired(now = new Date(), opts: { dryRun?: boolean } = {}): Promise<PurgeCounts> {
  const dry = opts.dryRun === true;
  const out: PurgeCounts = { inquiries: 0, personalUsagePeriods: 0, auditEvents: 0, jobs: 0, alerts: 0 };

  const tenants = await db.tenant.findMany({ select: { id: true, retentionMonths: true } });
  for (const t of tenants) {
    const before = monthsAgo(now, t.retentionMonths);
    out.inquiries += dry ? await db.inquiry.count({ where: { tenantId: t.id, createdAt: { lt: before } } }) : (await db.inquiry.deleteMany({ where: { tenantId: t.id, createdAt: { lt: before } } })).count;
    if (!dry) out.personalUsagePeriods += await purgeExpiredPersonalData(t.id, t.retentionMonths, now);
  }
  // 테넌트가 없는 문의(내부·공용)는 기본 보존 기간
  const baseline = monthsAgo(now, DEFAULT_RETENTION_MONTHS);
  out.inquiries += dry ? await db.inquiry.count({ where: { tenantId: null, createdAt: { lt: baseline } } }) : (await db.inquiry.deleteMany({ where: { tenantId: null, createdAt: { lt: baseline } } })).count;

  const auditBefore = monthsAgo(now, AUDIT_RETENTION_MONTHS);
  out.auditEvents = dry ? await db.auditEvent.count({ where: { at: { lt: auditBefore } } }) : (await db.auditEvent.deleteMany({ where: { at: { lt: auditBefore } } })).count;

  const jobBefore = daysAgo(now, JOB_RETENTION_DAYS);
  const jobWhere = { status: { in: ["succeeded", "failed"] }, finishedAt: { lt: jobBefore } };
  out.jobs = dry ? await db.job.count({ where: jobWhere }) : (await db.job.deleteMany({ where: jobWhere })).count;

  const alertBefore = monthsAgo(now, ALERT_RETENTION_MONTHS);
  out.alerts = dry ? await db.alert.count({ where: { sentAt: { lt: alertBefore } } }) : (await db.alert.deleteMany({ where: { sentAt: { lt: alertBefore } } })).count;

  if (!dry) {
    await db.auditEvent.create({ data: { tenantId: null, action: "retention.purge", targetType: "retention", diff: out } });
    log.info("retention.purge", { count: Object.values(out).reduce((a, b) => a + b, 0) });
  }
  return out;
}
