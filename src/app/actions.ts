"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { humanizeAiError } from "@/lib/ai/errors";
import { enqueue } from "@/lib/jobs/queue";
import { importQa76, registerUpload, uploadMaxBytes } from "@/lib/ingest/ingest";
import { addEntity, retireEntity } from "@/lib/mask/entities";
import { approveDeletion, cancelOffboarding, confirmExport, startOffboarding } from "@/lib/offboarding/flow";
import { publishTenantFaq } from "@/lib/tenant/faq";
import { setTenantEngine, setTenantMonthlyLimitUsd } from "@/lib/tenant/settings";
import { createContextRecord, retireContextRecord, type ContextKind, type SourceRef } from "@/lib/tenant/context";
import { approveCandidate, assignPlanToUnspecified, bulkApprove, mergeCandidate, rejectCandidate } from "@/lib/review/approval";
import { inquiryDiscard, inquiryLinkExisting, inquiryToCandidate, setVerdict } from "@/lib/inquiry/resolve";
import { ask, type AskResult } from "@/lib/ask/ask";
import { importOfficialIndex } from "@/lib/ask/official";
import { LOCAL_INGEST_DENIED, localPathIngestEnabled } from "@/lib/ingest/local";
import { ignoreCandidate } from "@/lib/docs/check";
import { adoptCandidates } from "@/lib/docs/adopt";
import { clearReconfirms, startRevision } from "@/lib/docs/reconfirm";
import { db } from "@/lib/tenancy";
import { defineAction, ROLES } from "@/lib/auth/guard";
import type { SessionRole } from "@/lib/auth/types";
import { registerKey, revokeKey } from "@/lib/analytics/keys";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

/** 권한이 모자랄 때 돌려줄 결과. 진입점마다 역할을 명시한다(ADR-004, docs/API.md 표). */
const denyResult = (message: string): ActionResult => ({ ok: false, message });
const act = <A extends unknown[]>(name: string, roles: readonly SessionRole[], fn: (...args: A) => Promise<ActionResult>) => defineAction(name, roles, fn, denyResult);

function fail(e: unknown): ActionResult {
  return { ok: false, message: humanizeAiError(e) };
}

/** 로컬 절대 경로 등록(개발 전용). 파일을 읽어 업로드와 같은 경로로 저장소에 올리고 파싱 작업을 등록한다. */
export const ingestPathAction = act("ingestPathAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  if (!localPathIngestEnabled()) return { ok: false, message: LOCAL_INGEST_DENIED };
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    if (!p) return { ok: false, message: "경로를 입력하세요." };
    if (!fs.existsSync(p)) return { ok: false, message: "파일이 없습니다." };
    const r = await registerUpload(path.basename(p), fs.readFileSync(p));
    revalidatePath("/assets");
    return { ok: true, message: `등록 완료 (asset ${r.assetId.slice(0, 8)}) — 파싱 작업을 등록했습니다. 아래 최근 작업에서 진행을 확인하세요.` };
  } catch (e) {
    return fail(e);
  }
});

/** 브라우저 업로드. 저장소에 올리고 파싱 작업을 등록한다(파싱은 작업자가 한다). */
export const uploadAction = act("uploadAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const f = form.get("file");
    if (!(f instanceof File) || f.size === 0) return { ok: false, message: "파일을 선택하세요." };
    if (f.size > uploadMaxBytes()) return { ok: false, message: `파일이 너무 큽니다(최대 ${uploadMaxBytes() / 1024 / 1024}MB).` };
    const r = await registerUpload(f.name, Buffer.from(await f.arrayBuffer()));
    revalidatePath("/assets");
    return { ok: true, message: `업로드 완료 (asset ${r.assetId.slice(0, 8)}) — 파싱 작업을 등록했습니다. 아래 최근 작업에서 진행을 확인하세요.` };
  } catch (e) {
    return fail(e);
  }
});

/** AI 분해는 오래 걸려서 작업으로 등록한다. 진행 상황은 자산 화면의 "최근 작업"에 보인다. */
export const decomposeAction = act("decomposeAction", ROLES.operator, async (assetId: string): Promise<ActionResult> => {
  try {
    const asset = await db.asset.findUnique({ where: { id: assetId }, select: { tenantId: true, status: true } });
    if (!asset) return { ok: false, message: "파일을 찾을 수 없습니다." };
    if (asset.status !== "parsed") return { ok: false, message: "파싱이 끝난 파일만 분해할 수 있습니다." };
    const r = await enqueue({ type: "ai.decompose", tenantId: asset.tenantId, payload: { assetId }, key: `ai.decompose:${assetId}`, actor: "operator" });
    revalidatePath("/assets");
    return { ok: true, message: r.deduped ? "이미 분해 작업이 진행 중입니다." : "분해 작업을 등록했습니다. 아래 최근 작업에서 진행을 확인하세요." };
  } catch (e) {
    return fail(e);
  }
});

export const importQa76Action = act("importQa76Action", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  if (!localPathIngestEnabled()) return { ok: false, message: LOCAL_INGEST_DENIED };
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    const r = await importQa76(p);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `76문항 들여오기 완료: ${r.rows}행 (즉답 ${r.review}건은 review, 나머지 draft)` };
  } catch (e) {
    return fail(e);
  }
});

export const approveAction = act("approveAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const id = String(form.get("id"));
    const c = await approveCandidate(id, {
      question: String(form.get("question") ?? "").trim(),
      answer: String(form.get("answer") ?? "").trim(),
      category: String(form.get("category") ?? "기능"),
      validFrom: String(form.get("validFrom") ?? "").trim() || null,
      maskConfirmed: form.get("maskConfirmed") === "on",
      validityConfirmed: form.get("validityConfirmed") === "on",
      articleType: String(form.get("articleType") ?? "faq"),
      audience: String(form.get("audience") ?? "both"),
      appliesTo: form.getAll("appliesTo").map(String),
    });
    revalidatePath("/review");
    revalidatePath("/contents");
    return { ok: true, message: `승인 → Gold 등록 (${c.id.slice(0, 8)})` };
  } catch (e) {
    return fail(e);
  }
});

export const rejectAction = act("rejectAction", ROLES.operator, async (id: string): Promise<ActionResult> => {
  try {
    await rejectCandidate(id);
    revalidatePath("/review");
    return { ok: true, message: "반려했습니다." };
  } catch (e) {
    return fail(e);
  }
});

export const mergeAction = act("mergeAction", ROLES.operator, async (id: string, contentId: string): Promise<ActionResult> => {
  try {
    await mergeCandidate(id, contentId);
    revalidatePath("/review");
    revalidatePath("/contents");
    return { ok: true, message: "기존 Q&A에 출처를 병합했습니다." };
  } catch (e) {
    return fail(e);
  }
});

// ───────── F1 문의창구 ─────────

export type AskState = { result?: AskResult; error?: string } | null;

export const askAction = defineAction("askAction", ROLES.any, async (_: AskState, form: FormData): Promise<AskState> => {
  const q = String(form.get("question") ?? "").trim();
  if (q.length < 2) return { error: "질문을 입력하세요." };
  try {
    const plan = String(form.get("plan") ?? "");
    const result = await ask(q, { plan: plan || null });
    revalidatePath("/unresolved");
    revalidatePath("/app/admin");
    return { result };
  } catch (e) {
    return { error: fail(e).message };
  }
}, (message) => ({ error: message }));

export const importOfficialAction = act("importOfficialAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  if (!localPathIngestEnabled()) return { ok: false, message: LOCAL_INGEST_DENIED };
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    const r = await importOfficialIndex(p);
    return { ok: true, message: `공식 근거 인덱스 ${r.docs}건 등록(갱신)` };
  } catch (e) {
    return fail(e);
  }
});

export const verdictAction = act("verdictAction", ROLES.operator, async (inquiryId: string, verdict: "correct" | "incorrect" | "hold", note: string): Promise<ActionResult> => {
  try {
    await setVerdict(inquiryId, verdict, note);
    return { ok: true, message: `판정 저장: ${verdict}` };
  } catch (e) {
    return fail(e);
  }
});

export const resolveAction = act("resolveAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const id = String(form.get("inquiryId"));
    const action = String(form.get("action"));
    if (action === "to_candidate") {
      const answer = String(form.get("answer") ?? "").trim();
      if (answer.length < 10) return { ok: false, message: "답을 10자 이상 써 주세요." };
      const cid = await inquiryToCandidate(id, answer, String(form.get("category") ?? "기능"));
      revalidatePath("/review");
      revalidatePath("/unresolved");
      return { ok: true, message: `검수 큐로 보냈습니다 (후보 ${cid.slice(0, 8)})` };
    }
    if (action === "link_existing") {
      const contentId = String(form.get("contentId") ?? "").trim();
      if (!contentId) return { ok: false, message: "연결할 FAQ를 고르세요." };
      await inquiryLinkExisting(id, contentId);
      revalidatePath("/unresolved");
      revalidatePath("/contents");
      return { ok: true, message: "기존 FAQ에 연결했습니다." };
    }
    if (action === "discard") {
      await inquiryDiscard(id, String(form.get("note") ?? ""));
      revalidatePath("/unresolved");
      return { ok: true, message: "폐기했습니다." };
    }
    return { ok: false, message: "알 수 없는 액션" };
  } catch (e) {
    return fail(e);
  }
});

export const assignPlanAction = act("assignPlanAction", ROLES.operator, async (assetId: string, plan: string): Promise<ActionResult> => {
  try {
    const n = await assignPlanToUnspecified(assetId, plan);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `적용 플랜 미지정 ${n}건에 ${plan}을 지정했습니다.` };
  } catch (e) {
    return fail(e);
  }
});

export const bulkApproveAction = act("bulkApproveAction", ROLES.operator, async (assetId: string): Promise<ActionResult> => {
  try {
    const r = await bulkApprove(assetId);
    revalidatePath("/review");
    revalidatePath("/contents");
    return { ok: true, message: `일괄 승인 ${r.ok}건 · 제외 ${r.skipped}건 · 플래그로 남은 건 ${r.flaggedExcluded}건` };
  } catch (e) {
    return fail(e);
  }
});

// ───────── 공식 문서 변경 감시 (#1) ─────────

/** RV-42 "지금 확인": 건너뛰던 문서도 다시 시도하는 작업을 등록한다. 호스트당 1초 간격이라 25건이면 30초쯤 걸린다. */
export const checkDocsAction = act("checkDocsAction", ROLES.operator, async (): Promise<ActionResult> => {
  try {
    const r = await enqueue({ type: "docs.check", payload: { force: true }, key: "docs.check", actor: "operator" });
    revalidatePath("/assets");
    return { ok: true, message: r.deduped ? "이미 확인 작업이 진행 중입니다." : "확인 작업을 등록했습니다. 30초쯤 걸립니다." };
  } catch (e) {
    return fail(e);
  }
});

export const clearReconfirmAction = act("clearReconfirmAction", ROLES.operator, async (reconfirmIds: string[], note: string): Promise<ActionResult> => {
  try {
    if (!reconfirmIds.length) return { ok: false, message: "해소할 FAQ를 체크하세요." };
    const r = await clearReconfirms(reconfirmIds, note);
    revalidatePath("/review");
    revalidatePath("/contents");
    revalidatePath("/");
    return { ok: true, message: `${r.cleared}건 영향 없음으로 해소 · 마지막 확인일 갱신 ${r.verified}건` };
  } catch (e) {
    return fail(e);
  }
});

export const startRevisionAction = act("startRevisionAction", ROLES.operator, async (contentId: string): Promise<ActionResult> => {
  try {
    const r = await startRevision(contentId);
    revalidatePath("/review");
    return { ok: true, message: r.created ? "개정 후보를 검수 큐에 만들었습니다. 개별 확인 탭에서 답을 고쳐 승인하세요." : "이미 개정 후보가 있습니다." };
  } catch (e) {
    return fail(e);
  }
});

/** ADR-014 ①: 공식 문서 후보 채택(운영자, 사람의 결정). 채택된 문서는 S-### 코드로 등록되고 바로 기준선 수집 작업이 등록된다. */
export const adoptDocCandidatesAction = act("adoptDocCandidatesAction", ROLES.operator, async (ids: string[]): Promise<ActionResult> => {
  try {
    const clean = [...new Set((ids ?? []).filter((x) => typeof x === "string" && x))].slice(0, 200);
    if (!clean.length) return { ok: false, message: "채택할 후보를 고르세요." };
    const r = await adoptCandidates(clean, "operator");
    revalidatePath("/assets");
    const codes = r.adopted.map((a) => a.code);
    return { ok: true, message: `${r.adopted.length}건 채택${codes.length ? ` (${codes[0]}${codes.length > 1 ? `~${codes[codes.length - 1]}` : ""})` : ""}${r.skipped.length ? ` · 건너뜀 ${r.skipped.length}건` : ""}${r.jobId ? " · 기준선 수집 작업 등록" : ""}` };
  } catch (e) {
    return fail(e);
  }
});

export const ignoreDocCandidateAction = act("ignoreDocCandidateAction", ROLES.operator, async (id: string): Promise<ActionResult> => {
  try {
    await ignoreCandidate(id);
    revalidatePath("/assets");
    return { ok: true, message: "무시했습니다." };
  } catch (e) {
    return fail(e);
  }
});

// ───────── F3 사용량 대시보드 ─────────

const PLANS = ["team", "enterprise", "bedrock"];

export const createTenantAction = act("createTenantAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const name = String(form.get("name") ?? "").trim();
    const seats = Number(form.get("seats") ?? 0);
    const plan = String(form.get("plan") ?? "");
    if (!name) return { ok: false, message: "고객사(테넌트) 이름을 입력하세요." };
    if (!Number.isInteger(seats) || seats < 1) return { ok: false, message: "시트 수는 1 이상의 정수입니다." };
    const t = await db.tenant.create({ data: { name, planTier: "growth", seatCount: seats, claudePlan: PLANS.includes(plan) ? plan : null } });
    revalidatePath("/usage");
    return { ok: true, message: `테넌트를 만들었습니다 (${t.id.slice(0, 8)})` };
  } catch (e) {
    return fail(e);
  }
});

/** 키는 검증을 통과해야 저장되며, 화면에는 다시 보여 주지 않는다 (F3-68). */
export const registerKeyAction = act("registerKeyAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const r = await registerKey(String(form.get("tenantId")), String(form.get("key") ?? ""));
    revalidatePath("/usage");
    return r.ok ? { ok: true, message: `키를 등록했습니다 (…${r.last4}). "지금 수집"으로 첫 수집을 실행하세요.` } : { ok: false, message: r.message };
  } catch (e) {
    return fail(e);
  }
});

export const revokeKeyAction = act("revokeKeyAction", ROLES.operator, async (tenantId: string): Promise<ActionResult> => {
  try {
    await revokeKey(tenantId);
    revalidatePath("/usage");
    return { ok: true, message: "키를 폐기하고 파일을 삭제했습니다." };
  } catch (e) {
    return fail(e);
  }
});

/** 키가 등록된 테넌트의 "지금 수집": 연속 실패로 건너뛰던 곳도 다시 시도하는 작업을 등록한다. 호출 사이 2초라 1분쯤 걸린다. */
export const collectNowAction = act("collectNowAction", ROLES.operator, async (tenantId: string): Promise<ActionResult> => {
  try {
    const r = await enqueue({ type: "analytics.collect", tenantId, payload: { force: true }, key: `analytics.collect:${tenantId}`, actor: "operator" });
    revalidatePath("/usage");
    return { ok: true, message: r.deduped ? "이미 수집 작업이 진행 중입니다." : "수집 작업을 등록했습니다. 1분쯤 걸립니다." };
  } catch (e) {
    return fail(e);
  }
});

export const setGroupNameAction = act("setGroupNameAction", ROLES.operator, async (tenantId: string, rbacGroupId: string, displayName: string): Promise<ActionResult> => {
  try {
    const name = displayName.trim();
    if (!name) {
      await db.analyticsGroupName.deleteMany({ where: { tenantId, rbacGroupId, source: "manual" } });
    } else {
      await db.analyticsGroupName.upsert({ where: { tenantId_rbacGroupId: { tenantId, rbacGroupId } }, update: { displayName: name, source: "manual" }, create: { tenantId, rbacGroupId, displayName: name, source: "manual" } });
    }
    revalidatePath("/usage");
    return { ok: true, message: name ? "이름을 저장했습니다." : "이름 매핑을 지웠습니다." };
  } catch (e) {
    return fail(e);
  }
});

// ───────── 마스킹 사전 (T15) ─────────

export const addMaskEntityAction = act("addMaskEntityAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const r = await addEntity(String(form.get("name") ?? ""), "operator", String(form.get("note") ?? ""));
    revalidatePath("/masking");
    return r.ok ? { ok: true, message: "사전에 추가했습니다." } : { ok: false, message: r.message };
  } catch (e) {
    return fail(e);
  }
});

export const retireMaskEntityAction = act("retireMaskEntityAction", ROLES.operator, async (id: string): Promise<ActionResult> => {
  try {
    const ok = await retireEntity(id);
    revalidatePath("/masking");
    return ok ? { ok: true, message: "퇴역시켰습니다(이력은 남습니다)." } : { ok: false, message: "이미 퇴역했거나 없는 항목입니다." };
  } catch (e) {
    return fail(e);
  }
});

// ───────── 오프보딩 (ADR-011, RB-10) ─────────
// 삭제 승인은 사람(운영자 세션)만 — DB 트리거가 시스템 작업·고객 역할의 승인을 막는다(P2).

const flow = (r: { ok: boolean; message: string }): ActionResult => ({ ok: r.ok, message: r.message });

/** S1-3 (Q113): 테넌트의 답변 엔진 변경 — 운영자 승인 행위. 감사 기록은 setTenantEngine이 남긴다. */
export const setTenantEngineAction = act("setTenantEngineAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const tenantId = String(form.get("tenantId") ?? "");
    const engine = String(form.get("engine") ?? "");
    if (!tenantId) return { ok: false, message: "테넌트가 없습니다." };
    await setTenantEngine(tenantId, engine, "operator");
    revalidatePath("/tenants");
    return { ok: true, message: `답변 엔진을 ${engine}(으)로 바꿨습니다. 이전 엔진의 캐시는 쓰지 않습니다.` };
  } catch (e) {
    return fail(e);
  }
});

/** S1-3: 테넌트 AI 월 상한 변경(ADR-010: 증액은 운영자 승인 행위). */
export const setTenantAiLimitAction = act("setTenantAiLimitAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const tenantId = String(form.get("tenantId") ?? "");
    const usd = Number(form.get("usd") ?? NaN);
    if (!tenantId) return { ok: false, message: "테넌트가 없습니다." };
    await setTenantMonthlyLimitUsd(tenantId, usd, "operator");
    revalidatePath("/tenants");
    return { ok: true, message: `AI 월 상한을 $${usd.toFixed(2)}로 바꿨습니다.` };
  } catch (e) {
    return fail(e);
  }
});

export const startOffboardingAction = act("startOffboardingAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const r = await startOffboarding(String(form.get("tenantId") ?? ""), String(form.get("noticeDate") ?? ""), "operator");
    revalidatePath("/offboarding");
    return flow(r);
  } catch (e) {
    return fail(e);
  }
});

export const confirmExportAction = act("confirmExportAction", ROLES.operator, async (exportId: string): Promise<ActionResult> => {
  try {
    const r = await confirmExport(exportId, "operator");
    revalidatePath("/offboarding");
    return flow(r);
  } catch (e) {
    return fail(e);
  }
});

export const approveDeletionAction = act("approveDeletionAction", ROLES.operator, async (deleteId: string): Promise<ActionResult> => {
  try {
    const r = await approveDeletion(deleteId, "operator");
    revalidatePath("/offboarding");
    return flow(r);
  } catch (e) {
    return fail(e);
  }
});

export const cancelOffboardingAction = act("cancelOffboardingAction", ROLES.operator, async (tenantId: string): Promise<ActionResult> => {
  try {
    const r = await cancelOffboarding(tenantId, "operator");
    revalidatePath("/offboarding");
    return flow(r);
  } catch (e) {
    return fail(e);
  }
});

// ───────── 고객사 관리자: 사내 FAQ (F5, S3-2) ─────────
// 게시는 사람(관리자)만 — DB 트리거 guard_publish가 역할을 한 번 더 검사한다(P2).

export const tenantFaqAction = act("tenantFaqAction", ROLES.admin, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const r = await publishTenantFaq(
      { question: String(form.get("question") ?? ""), answer: String(form.get("answer") ?? ""), category: String(form.get("category") ?? "") || null, inquiryId: String(form.get("inquiryId") ?? "") || null },
      "tenant_admin",
    );
    revalidatePath("/app");
    revalidatePath("/app/faq");
    revalidatePath("/app/admin");
    return r.ok ? { ok: true, message: "사내 FAQ로 게시했습니다. 임직원 질문에 바로 쓰입니다." } : { ok: false, message: r.message };
  } catch (e) {
    return fail(e);
  }
});

/** F11 (ADR-015): 사내 컨텍스트(용어·규칙·결정·담당자) 작성·개정 — 관리자. 게이트는 createContextRecord가 건다. */
export const tenantContextAction = act("tenantContextAction", ROLES.admin, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const split = (s: string) => s.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
    const source = String(form.get("source") ?? "").trim();
    const sourceRefs: SourceRef[] = source ? [{ kind: /^https?:\/\//.test(source) ? "url" : "admin_note", value: source, date: new Date().toISOString().slice(0, 10) }] : [];
    const r = await createContextRecord({
      kind: String(form.get("kind") ?? "rule") as ContextKind, title: String(form.get("title") ?? ""), body: String(form.get("body") ?? ""),
      synonyms: split(String(form.get("synonyms") ?? "")), english: split(String(form.get("english") ?? "")), sourceRefs,
      effectiveFrom: String(form.get("effectiveFrom") ?? "") || null, supersedes: String(form.get("supersedes") ?? "") || null,
    }, "tenant_admin");
    revalidatePath("/app/admin");
    revalidatePath("/app");
    return r.ok ? { ok: true, message: "저장했습니다. 다음 답변부터 사내 컨텍스트로 쓰입니다." } : { ok: false, message: r.message };
  } catch (e) {
    return fail(e);
  }
});

export const tenantContextRetireAction = act("tenantContextRetireAction", ROLES.admin, async (id: string): Promise<ActionResult> => {
  try {
    await retireContextRecord(id, "tenant_admin");
    revalidatePath("/app/admin");
    return { ok: true, message: "폐기했습니다(이력은 남습니다)." };
  } catch (e) {
    return fail(e);
  }
});

export const tenantDiscardInquiryAction = act("tenantDiscardInquiryAction", ROLES.admin, async (inquiryId: string, note: string): Promise<ActionResult> => {
  try {
    await inquiryDiscard(inquiryId, note.trim() || "관리자 폐기");
    revalidatePath("/app/admin");
    return { ok: true, message: "폐기했습니다." };
  } catch (e) {
    return fail(e);
  }
});

