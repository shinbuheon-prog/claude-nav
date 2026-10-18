import { enqueue } from "../jobs/queue";
import { db } from "../tenancy";
import { deleteTenantData } from "./delete";
import { buildExport, exportPrefix } from "./export";

/**
 * 오프보딩 흐름 (ADR-011, RB-10): 해지 통보 → 내보내기 → 고객 수령 확인 → 30일 유예 → 삭제(사람 승인) → 증빙.
 * 삭제 승인은 사람(운영자 세션)만 할 수 있다 — DB 트리거 `guard_delete_approval`이 시스템 작업·고객 역할의 승인을 막는다(P2).
 * 테넌트 상태는 `readonly`로 바뀌지만, 읽기 전용을 실제로 강제하는 것은 아직 없다(BILLING 단계).
 */
export const GRACE_DAYS = 30;
const KST = 9 * 3600_000;
export const kstToday = (now = new Date()) => new Date(now.getTime() + KST).toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(asDate(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(asDate(s).getTime()) && asDate(s).toISOString().slice(0, 10) === s;

export type FlowResult = { ok: true; message: string } | { ok: false; message: string };

/** 해지 통보 접수: 내보내기·삭제 요청을 만들고 내보내기 작업을 등록한다. */
export async function startOffboarding(tenantId: string, noticeDate: string, actor: string): Promise<FlowResult> {
  if (!isDate(noticeDate)) return { ok: false, message: "해지 통보일 형식이 올바르지 않습니다(YYYY-MM-DD)." };
  const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) return { ok: false, message: "테넌트를 찾을 수 없습니다." };
  const open = await db.dataExport.findFirst({ where: { tenantId, status: { in: ["requested", "ready", "approved", "running"] } } });
  if (open) return { ok: false, message: "이미 진행 중인 오프보딩이 있습니다." };
  const ref = tenantId;
  const exp = await db.dataExport.create({ data: { tenantId, tenantRef: ref, kind: "export", requestedBy: actor, noticeDate: asDate(noticeDate) } });
  await db.dataExport.create({ data: { tenantId, tenantRef: ref, kind: "delete", requestedBy: actor, noticeDate: asDate(noticeDate), notBefore: asDate(addDays(noticeDate, GRACE_DAYS)) } });
  await db.tenant.update({ where: { id: tenantId }, data: { status: "readonly" } });
  await db.auditEvent.create({ data: { tenantId: null, action: "tenant.offboard_start", targetType: "tenant", targetId: tenantId, diff: { noticeDate, notBefore: addDays(noticeDate, GRACE_DAYS) } } });
  await enqueue({ type: "tenant.export", tenantId, payload: { exportId: exp.id }, key: `tenant.export:${exp.id}`, actor: "operator" });
  return { ok: true, message: "해지 통보를 접수했습니다. 내보내기 작업을 등록했습니다." };
}

/** 작업자: 내보내기를 만들고 요청을 ready로 바꾼다. */
export async function runExport(exportId: string): Promise<{ files: number; rows: number }> {
  const req = await db.dataExport.findUnique({ where: { id: exportId } });
  if (!req || req.kind !== "export" || !req.tenantId) throw new Error("내보내기 요청을 찾을 수 없습니다.");
  const manifest = await buildExport(req.tenantId, exportId);
  await db.dataExport.update({ where: { id: exportId }, data: { status: "ready", storagePrefix: exportPrefix(req.tenantId, exportId), manifest: manifest as object, lastError: null } });
  return { files: manifest.files.length, rows: manifest.files.filter((f) => f.name.endsWith(".json")).reduce((a, f) => a + f.rows, 0) };
}

/** 고객이 내보내기를 받았음을 운영자가 확인한다(삭제 승인의 선행 조건). */
export async function confirmExport(exportId: string, actor: string): Promise<FlowResult> {
  const req = await db.dataExport.findUnique({ where: { id: exportId } });
  if (!req || req.kind !== "export") return { ok: false, message: "내보내기 요청을 찾을 수 없습니다." };
  if (req.status !== "ready") return { ok: false, message: "내보내기가 아직 준비되지 않았습니다." };
  if (req.confirmedAt) return { ok: false, message: "이미 수령 확인을 했습니다." };
  await db.dataExport.update({ where: { id: exportId }, data: { confirmedAt: new Date() } });
  await db.auditEvent.create({ data: { tenantId: null, action: "tenant.export_confirm", targetType: "data_export", targetId: exportId, diff: { by: actor } } });
  return { ok: true, message: "고객 수령을 확인했습니다." };
}

export type ApprovalCheck = { ok: true } | { ok: false; reason: string };

/** 삭제 승인 조건(순수 규칙): 내보내기 수령 확인, 유예 기간 경과, 아직 승인 전. */
export function checkDeletionApproval(del: { status: string; notBefore: Date | null }, exp: { status: string; confirmedAt: Date | null } | null, today: string): ApprovalCheck {
  if (del.status !== "requested") return { ok: false, reason: "승인할 수 있는 상태가 아닙니다." };
  if (!exp || exp.status !== "ready") return { ok: false, reason: "내보내기가 준비되지 않았습니다." };
  if (!exp.confirmedAt) return { ok: false, reason: "고객의 내보내기 수령 확인이 필요합니다." };
  if (!del.notBefore || del.notBefore.toISOString().slice(0, 10) > today) return { ok: false, reason: `유예 기간이 끝나지 않았습니다(${del.notBefore ? del.notBefore.toISOString().slice(0, 10) : "?"} 이후).` };
  return { ok: true };
}

/** 삭제 승인: 사람(운영자) 세션에서만 성공한다(DB 트리거). 승인되면 삭제 작업을 등록한다. */
export async function approveDeletion(deleteId: string, actor: string, now = new Date()): Promise<FlowResult> {
  const del = await db.dataExport.findUnique({ where: { id: deleteId } });
  if (!del || del.kind !== "delete" || !del.tenantId) return { ok: false, message: "삭제 요청을 찾을 수 없습니다." };
  const exp = await db.dataExport.findFirst({ where: { tenantId: del.tenantId, kind: "export" }, orderBy: { requestedAt: "desc" } });
  const check = checkDeletionApproval(del, exp, kstToday(now));
  if (!check.ok) return { ok: false, message: check.reason };
  await db.dataExport.update({ where: { id: deleteId }, data: { status: "approved", approvedBy: actor, approvedAt: now } });
  await db.auditEvent.create({ data: { tenantId: null, action: "tenant.delete_approve", targetType: "data_export", targetId: deleteId, diff: { by: actor } } });
  // 전역 작업으로 등록: 삭제가 테넌트의 jobs 행(이 작업 자신)까지 지우므로 테넌트에 묶지 않는다
  await enqueue({ type: "tenant.delete", payload: { requestId: deleteId }, key: `tenant.delete:${deleteId}`, actor: "operator" });
  return { ok: true, message: "삭제를 승인했습니다. 삭제 작업을 등록했습니다(되돌릴 수 없습니다)." };
}

export async function cancelOffboarding(tenantId: string, actor: string): Promise<FlowResult> {
  const r = await db.dataExport.updateMany({ where: { tenantId, status: { in: ["requested", "ready"] } }, data: { status: "cancelled" } });
  if (r.count === 0) return { ok: false, message: "취소할 요청이 없습니다(승인된 삭제는 취소할 수 없습니다)." };
  await db.tenant.update({ where: { id: tenantId }, data: { status: "active" } });
  await db.auditEvent.create({ data: { tenantId: null, action: "tenant.offboard_cancel", targetType: "tenant", targetId: tenantId, diff: { by: actor } } });
  return { ok: true, message: "오프보딩을 취소하고 테넌트를 다시 활성화했습니다." };
}

/** 작업자: 승인된 삭제를 실행하고 증빙을 남긴다. 승인·유예 조건을 한 번 더 확인한다. */
export async function runDeletion(requestId: string, now = new Date()): Promise<Record<string, number | boolean>> {
  const req = await db.dataExport.findUnique({ where: { id: requestId } });
  if (!req || req.kind !== "delete") throw new Error("삭제 요청을 찾을 수 없습니다.");
  if (req.status === "completed") return (req.evidence ?? {}) as Record<string, number | boolean>;
  if (!["approved", "running"].includes(req.status) || !req.approvedAt || !req.approvedBy) throw new Error("승인되지 않은 삭제 요청입니다.");
  if (!req.notBefore || req.notBefore.toISOString().slice(0, 10) > kstToday(now)) throw new Error("유예 기간이 끝나지 않았습니다.");
  const tenantId = req.tenantId ?? req.tenantRef;
  await db.dataExport.update({ where: { id: requestId }, data: { status: "running" } });
  try {
    const evidence = await deleteTenantData(tenantId);
    await db.dataExport.update({ where: { id: requestId }, data: { status: "completed", completedAt: new Date(), evidence, lastError: null } });
    await db.auditEvent.create({ data: { tenantId: null, action: "tenant.deleted", targetType: "tenant", targetId: tenantId, diff: { requestId, ...evidence } } });
    return evidence;
  } catch (e) {
    await db.dataExport.update({ where: { id: requestId }, data: { status: "approved", lastError: (e instanceof Error ? e.message : String(e)).slice(0, 300) } });
    throw e;
  }
}

/** 삭제 증빙서 본문(고객에게 전달). 영역별 건수와 시각만 담는다. */
export function renderDeletionCertificate(req: { tenantRef: string; noticeDate: Date | null; approvedAt: Date | null; completedAt: Date | null; evidence: unknown }): string {
  const ev = (req.evidence ?? {}) as Record<string, number | boolean>;
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "-");
  const rows = Object.entries(ev).map(([k, v]) => `- ${k}: ${typeof v === "boolean" ? (v ? "삭제함" : "아님") : `${v}건`}`);
  return [
    "# 데이터 삭제 증빙서",
    "",
    `- 대상 테넌트 식별자: ${req.tenantRef}`,
    `- 해지 통보일: ${day(req.noticeDate)}`,
    `- 삭제 승인일: ${day(req.approvedAt)}`,
    `- 삭제 완료일: ${day(req.completedAt)}`,
    "",
    "## 삭제한 영역",
    ...rows,
    "",
    "## 유의 사항",
    "- 백업에서 사라지는 데는 최대 35일이 더 걸립니다(그 기간 백업은 복구 목적 외에 사용하지 않습니다).",
    "- 이 증빙서는 법률 자문이 아니며, 계약상 효력은 법무 확인을 거친 문서 기준입니다.",
  ].join("\n");
}
