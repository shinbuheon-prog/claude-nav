import { analyticsSecretName } from "../analytics/keys";
import { getSecrets } from "../secrets";
import { deletePrefix, getStore } from "../storage";
import { db } from "../tenancy";

/**
 * 테넌트 데이터 삭제 (ADR-011). 되돌릴 수 없으므로 사람의 승인(`data_exports`의 approved, DB 트리거가 운영자 역할만 허용)이 있는 요청에서만 호출된다.
 * 순서: 저장소 객체 → 비밀 → DB(자식 → 부모). 각 단계는 멱등이라 중간에 죽어도 다시 실행하면 이어서 끝난다.
 * 삭제 증빙은 `data_exports.evidence`(영역별 건수)와 테넌트 없는 감사 이벤트 `tenant.deleted`에 남는다 — 테넌트가 사라진 뒤에도 남고 개인정보는 없다.
 * 백업에서 사라지는 데는 별도로 최대 35일이 걸린다(고객 고지 사항).
 */
export type DeletionEvidence = Record<string, number | boolean>;

export async function deleteTenantData(tenantId: string): Promise<DeletionEvidence> {
  const ev: DeletionEvidence = {};
  ev.storageObjects = await deletePrefix(getStore(), `tenants/${tenantId}/`);
  await getSecrets().delete(analyticsSecretName(tenantId));
  ev.secretDeleted = true;

  const t = { tenantId };
  await db.$transaction(
    async (tx) => {
      ev.contentReconfirm = (await tx.contentReconfirm.deleteMany({ where: t })).count;
      ev.qaCandidates = (await tx.qaCandidate.deleteMany({ where: t })).count;
      ev.contents = (await tx.content.deleteMany({ where: t })).count; // promotions·embeddings는 cascade
      ev.assets = (await tx.asset.deleteMany({ where: t })).count; // asset_pages는 cascade
      ev.inquiries = (await tx.inquiry.deleteMany({ where: t })).count;
      ev.users = (await tx.user.deleteMany({ where: t })).count;
      ev.usageUploads = (await tx.usageUpload.deleteMany({ where: t })).count; // usage_rows는 cascade
      ev.analyticsRaw = (await tx.analyticsRaw.deleteMany({ where: t })).count;
      ev.analyticsSummaries = (await tx.analyticsDailySummary.deleteMany({ where: t })).count;
      ev.analyticsUserSpend = (await tx.analyticsUserSpend.deleteMany({ where: t })).count;
      ev.analyticsAdoption = (await tx.analyticsAdoption.deleteMany({ where: t })).count;
      ev.analyticsGroupNames = (await tx.analyticsGroupName.deleteMany({ where: t })).count;
      ev.aiUsage = (await tx.aiUsageDaily.deleteMany({ where: t })).count;
      ev.entitlements = (await tx.tenantEntitlement.deleteMany({ where: t })).count;
      ev.analyticsKeys = (await tx.analyticsKey.deleteMany({ where: t })).count;
      ev.subscriptions = (await tx.subscription.deleteMany({ where: t })).count;
      ev.jobs = (await tx.job.deleteMany({ where: t })).count;
      ev.auditEvents = (await tx.auditEvent.deleteMany({ where: t })).count;
      ev.tenant = (await tx.tenant.deleteMany({ where: { id: tenantId } })).count; // data_exports.tenant_id는 SET NULL로 증빙 행이 남는다
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return ev;
}
