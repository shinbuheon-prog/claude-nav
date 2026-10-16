"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { approveCandidate, bulkApprove, decomposeAsset, importQa76, mergeCandidate, registerAndParse, rejectCandidate, uploadsDir } from "@/lib/ingest/pipeline";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

function fail(e: unknown): ActionResult {
  return { ok: false, message: e instanceof Error ? e.message : String(e) };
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
