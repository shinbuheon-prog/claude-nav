"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { humanizeAiError } from "@/lib/ai/errors";
import { decomposeAsset, importQa76, registerAndParse, uploadsDir } from "@/lib/ingest/ingest";
import { approveCandidate, assignPlanToUnspecified, bulkApprove, mergeCandidate, rejectCandidate } from "@/lib/review/approval";
import { inquiryDiscard, inquiryLinkExisting, inquiryToCandidate, setVerdict } from "@/lib/inquiry/resolve";
import { ask, type AskResult } from "@/lib/ask/ask";
import { importOfficialIndex } from "@/lib/ask/official";
import { LOCAL_INGEST_DENIED, localPathIngestEnabled } from "@/lib/ingest/local";
import { checkOfficialDocs, ignoreCandidate } from "@/lib/docs/check";
import { clearReconfirms, startRevision } from "@/lib/docs/reconfirm";
import { db } from "@/lib/tenancy";
import { defineAction, ROLES } from "@/lib/auth/guard";
import type { SessionRole } from "@/lib/auth/types";
import { collectTenant } from "@/lib/analytics/collect";
import { registerKey, revokeKey } from "@/lib/analytics/keys";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

/** 권한이 모자랄 때 돌려줄 결과. 진입점마다 역할을 명시한다(ADR-004, docs/API.md 표). */
const denyResult = (message: string): ActionResult => ({ ok: false, message });
const act = <A extends unknown[]>(name: string, roles: readonly SessionRole[], fn: (...args: A) => Promise<ActionResult>) => defineAction(name, roles, fn, denyResult);

function fail(e: unknown): ActionResult {
  return { ok: false, message: humanizeAiError(e) };
}

/** 로컬 절대 경로 등록 (v0는 같은 PC에서 돌므로 원본 경로를 바로 읽는다). */
export const ingestPathAction = act("ingestPathAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  if (!localPathIngestEnabled()) return { ok: false, message: LOCAL_INGEST_DENIED };
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    if (!p) return { ok: false, message: "경로를 입력하세요." };
    const r = await registerAndParse(p);
    revalidatePath("/assets");
    return { ok: true, message: `등록·파싱 완료: ${r.pages}페이지 (asset ${r.assetId.slice(0, 8)})` };
  } catch (e) {
    return fail(e);
  }
});

/** 브라우저 업로드. */
export const uploadAction = act("uploadAction", ROLES.operator, async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
  try {
    const f = form.get("file");
    if (!(f instanceof File) || f.size === 0) return { ok: false, message: "파일을 선택하세요." };
    const tmp = path.join(uploadsDir(), `upload_${Date.now()}_${f.name}`);
    fs.writeFileSync(tmp, Buffer.from(await f.arrayBuffer()));
    const r = await registerAndParse(tmp);
    fs.rmSync(tmp, { force: true });
    revalidatePath("/assets");
    return { ok: true, message: `업로드·파싱 완료: ${r.pages}페이지` };
  } catch (e) {
    return fail(e);
  }
});

export const decomposeAction = act("decomposeAction", ROLES.operator, async (assetId: string): Promise<ActionResult> => {
  try {
    const r = await decomposeAsset(assetId);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `후보 ${r.drafts.length}건 생성 · 페이지 ${r.pagesSent}건 전송/${r.pagesSkipped}건 건너뜀 · 토큰 ${r.tokensIn}/${r.tokensOut} · $${r.usd.toFixed(4)}` };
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

/** RV-42 "지금 확인": 건너뛰던 문서도 다시 시도한다. 호스트당 1초 간격이라 25건이면 30초쯤 걸린다. */
export const checkDocsAction = act("checkDocsAction", ROLES.operator, async (): Promise<ActionResult> => {
  try {
    const r = await checkOfficialDocs({ force: true });
    revalidatePath("/assets");
    revalidatePath("/review");
    revalidatePath("/");
    const parts = [`확인 ${r.checked}건`, `변경 ${r.changed.length}`, `기준선 ${r.baselines.length}`, `실패 ${r.failed.length}`];
    if (r.discovery) parts.push(r.discovery.error ? `신규 후보 조회 실패(${r.discovery.error})` : `신규 후보 +${r.discovery.added}`);
    return { ok: r.failed.length === 0, message: parts.join(" · ") + (r.failed.length ? ` — 실패: ${r.failed.map((f) => f.code).join(", ")}` : "") };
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

/** 키가 등록된 테넌트의 "지금 수집". 연속 실패로 건너뛰던 곳도 다시 시도한다. 호출 사이 2초라 1분쯤 걸린다. */
export const collectNowAction = act("collectNowAction", ROLES.operator, async (tenantId: string): Promise<ActionResult> => {
  try {
    const r = await collectTenant(tenantId, { force: true });
    revalidatePath("/usage");
    if (r.skipped) return { ok: false, message: r.skipped };
    if (r.authFailed) return { ok: false, message: "키가 거부되었습니다. 새 키를 등록하세요." };
    const parts = Object.entries(r.sections).map(([k, v]) => `${k} ${v.ok ? `✓${v.rows != null ? ` ${v.rows}행` : ""}` : `✗ ${v.note ?? ""}`}`);
    return { ok: Object.values(r.sections).every((s) => s.ok), message: `수집 완료(호출 ${r.calls}회): ${parts.join(" · ")}${r.truncated ? " · 그룹 분해 일부 생략" : ""}` };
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
