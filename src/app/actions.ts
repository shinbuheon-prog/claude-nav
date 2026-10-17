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
import { checkOfficialDocs, ignoreCandidate } from "@/lib/docs/check";
import { clearReconfirms, startRevision } from "@/lib/docs/reconfirm";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

function fail(e: unknown): ActionResult {
  return { ok: false, message: humanizeAiError(e) };
}

/** 로컬 절대 경로 등록 (v0는 같은 PC에서 돌므로 원본 경로를 바로 읽는다). */
export async function ingestPathAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    if (!p) return { ok: false, message: "경로를 입력하세요." };
    const r = await registerAndParse(p);
    revalidatePath("/assets");
    return { ok: true, message: `등록·파싱 완료: ${r.pages}페이지 (asset ${r.assetId.slice(0, 8)})` };
  } catch (e) {
    return fail(e);
  }
}

/** 브라우저 업로드. */
export async function uploadAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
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
}

export async function decomposeAction(assetId: string): Promise<ActionResult> {
  try {
    const r = await decomposeAsset(assetId);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `후보 ${r.drafts.length}건 생성 · 페이지 ${r.pagesSent}건 전송/${r.pagesSkipped}건 건너뜀 · 토큰 ${r.tokensIn}/${r.tokensOut} · $${r.usd.toFixed(4)}` };
  } catch (e) {
    return fail(e);
  }
}

export async function importQa76Action(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    const r = await importQa76(p);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `76문항 들여오기 완료: ${r.rows}행 (즉답 ${r.review}건은 review, 나머지 draft)` };
  } catch (e) {
    return fail(e);
  }
}

export async function approveAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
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
}

export async function rejectAction(id: string): Promise<ActionResult> {
  try {
    await rejectCandidate(id);
    revalidatePath("/review");
    return { ok: true, message: "반려했습니다." };
  } catch (e) {
    return fail(e);
  }
}

export async function mergeAction(id: string, contentId: string): Promise<ActionResult> {
  try {
    await mergeCandidate(id, contentId);
    revalidatePath("/review");
    revalidatePath("/contents");
    return { ok: true, message: "기존 Q&A에 출처를 병합했습니다." };
  } catch (e) {
    return fail(e);
  }
}

// ───────── F1 문의창구 ─────────

export type AskState = { result?: AskResult; error?: string } | null;

export async function askAction(_: AskState, form: FormData): Promise<AskState> {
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
}

export async function importOfficialAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const p = String(form.get("path") ?? "").trim().replace(/^"|"$/g, "");
    const r = await importOfficialIndex(p);
    return { ok: true, message: `공식 근거 인덱스 ${r.docs}건 등록(갱신)` };
  } catch (e) {
    return fail(e);
  }
}

export async function verdictAction(inquiryId: string, verdict: "correct" | "incorrect" | "hold", note: string): Promise<ActionResult> {
  try {
    await setVerdict(inquiryId, verdict, note);
    return { ok: true, message: `판정 저장: ${verdict}` };
  } catch (e) {
    return fail(e);
  }
}

export async function resolveAction(_: ActionResult | null, form: FormData): Promise<ActionResult> {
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
}

export async function assignPlanAction(assetId: string, plan: string): Promise<ActionResult> {
  try {
    const n = await assignPlanToUnspecified(assetId, plan);
    revalidatePath("/assets");
    revalidatePath("/review");
    return { ok: true, message: `적용 플랜 미지정 ${n}건에 ${plan}을 지정했습니다.` };
  } catch (e) {
    return fail(e);
  }
}

export async function bulkApproveAction(assetId: string): Promise<ActionResult> {
  try {
    const r = await bulkApprove(assetId);
    revalidatePath("/review");
    revalidatePath("/contents");
    return { ok: true, message: `일괄 승인 ${r.ok}건 · 제외 ${r.skipped}건 · 플래그로 남은 건 ${r.flaggedExcluded}건` };
  } catch (e) {
    return fail(e);
  }
}

// ───────── 공식 문서 변경 감시 (#1) ─────────

/** RV-42 "지금 확인": 건너뛰던 문서도 다시 시도한다. 호스트당 1초 간격이라 25건이면 30초쯤 걸린다. */
export async function checkDocsAction(): Promise<ActionResult> {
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
}

export async function clearReconfirmAction(reconfirmIds: string[], note: string): Promise<ActionResult> {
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
}

export async function startRevisionAction(contentId: string): Promise<ActionResult> {
  try {
    const r = await startRevision(contentId);
    revalidatePath("/review");
    return { ok: true, message: r.created ? "개정 후보를 검수 큐에 만들었습니다. 개별 확인 탭에서 답을 고쳐 승인하세요." : "이미 개정 후보가 있습니다." };
  } catch (e) {
    return fail(e);
  }
}

export async function ignoreDocCandidateAction(id: string): Promise<ActionResult> {
  try {
    await ignoreCandidate(id);
    revalidatePath("/assets");
    return { ok: true, message: "무시했습니다." };
  } catch (e) {
    return fail(e);
  }
}
