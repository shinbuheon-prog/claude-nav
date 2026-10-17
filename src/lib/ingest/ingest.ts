import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { currentContext, db } from "../tenancy";
import { enqueue } from "../jobs/queue";
import { NonRetryableError } from "../jobs/types";
import { assetKey, getStore, keyBelongsTo, safeFileName } from "../storage";
import { OPERATOR } from "../operator";
import { parseBytes, importQaMarkdown, SUPPORTED } from "./parse";
import { decomposePages } from "../ai/decompose";
import { findMaskHints } from "../masking";
import { loadEntities } from "../mask/entities";
import { findValidityHints } from "../validity";
import { stripInternalRefs } from "../internalRefs";
import { suggestMeta } from "../review/meta";

/** Bronze → Silver: 파일 등록, 페이지 파싱, AI 분해, 직접 들여오기. 승인은 review 모듈의 몫이다. */

/** 업로드 크기 상한(MB). 환경 변수 UPLOAD_MAX_MB, 기본 50. */
export const uploadMaxBytes = () => Math.max(1, Number(process.env.UPLOAD_MAX_MB ?? 50)) * 1024 * 1024;

/**
 * 1단계 ①: 파일 → 저장소 + Asset(uploaded) + `ingest.parse` 작업 등록 (ADR-006·008). 파싱은 작업자가 한다.
 * 원본은 객체 저장소에 테넌트 접두사 키로 둔다(`assets.s3_key`는 저장소 키). 파일은 이 프로세스 디스크에 남기지 않는다.
 */
export async function registerUpload(filename: string, bytes: Buffer): Promise<{ assetId: string; jobId: string }> {
  const ext = path.extname(filename).slice(1).toLowerCase();
  if (!(SUPPORTED as readonly string[]).includes(ext)) throw new Error(`지원하지 않는 형식: ${ext || "(확장자 없음)"}`);
  if (bytes.length === 0) throw new Error("빈 파일입니다.");
  if (bytes.length > uploadMaxBytes()) throw new Error(`파일이 너무 큽니다(최대 ${uploadMaxBytes() / 1024 / 1024}MB).`);
  const tenantId = currentContext().tenantId; // 운영자(테넌트 없음)가 올리면 공용 자산
  const assetId = randomUUID();
  const key = assetKey(tenantId, assetId, filename);
  await getStore().put(key, bytes);
  try {
    await db.asset.create({ data: { id: assetId, s3Key: key, filename: safeFileName(filename), kind: ext, uploadedBy: OPERATOR, status: "uploaded" } });
  } catch (e) {
    await getStore().delete(key).catch(() => {});
    throw e;
  }
  const job = await enqueue({ type: "ingest.parse", tenantId, payload: { assetId }, key: `ingest.parse:${assetId}`, actor: "operator" });
  return { assetId, jobId: job.id };
}

/**
 * 1단계 ②(작업자): 저장소의 원본을 파싱해 페이지로 저장한다. 멱등 — 이미 파싱됐으면 건너뛰고, 다시 실행하면 페이지를 새로 쓴다.
 * 파싱 실패는 파일 문제라 재시도하지 않고 asset을 failed로 표시한다(저장소 읽기 같은 일시 오류는 예외로 올려 재시도).
 */
export async function parseAsset(assetId: string): Promise<{ pages: number; skipped?: boolean }> {
  const asset = await db.asset.findUnique({ where: { id: assetId } });
  if (!asset) throw new NonRetryableError("파일을 찾을 수 없습니다.");
  if (asset.status === "parsed" || asset.status === "decomposed") return { pages: asset.pageCount ?? 0, skipped: true };
  if (!keyBelongsTo(asset.s3Key, asset.tenantId)) throw new NonRetryableError("저장소 키가 이 파일의 소유 영역이 아닙니다.");
  const bytes = await getStore().get(asset.s3Key);
  let doc;
  try {
    doc = await parseBytes(asset.filename, bytes);
  } catch (e) {
    await db.asset.update({ where: { id: assetId }, data: { status: "failed", error: `파싱 실패: ${(e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200)}` } });
    throw new NonRetryableError("파싱에 실패했습니다.");
  }
  await db.$transaction(async (tx) => {
    await tx.assetPage.deleteMany({ where: { assetId } });
    await tx.assetPage.createMany({ data: doc.pages.map((p) => ({ assetId, pageNo: p.page_no, title: p.title || null, text: p.text })) });
    await tx.asset.update({ where: { id: assetId }, data: { pageCount: doc.page_count, docDate: doc.doc_date ? new Date(doc.doc_date) : null, status: "parsed", error: null } });
  });
  return { pages: doc.page_count };
}

/** 2단계: Asset 페이지 → Q&A 후보 (Silver). AI 키가 필요하다. */
export async function decomposeAsset(assetId: string) {
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId }, include: { pages: { orderBy: { pageNo: "asc" } } } });
  const maxTokens = Number(process.env.MAX_INPUT_TOKENS_PER_FILE ?? 200000);
  const r = await decomposePages(
    asset.pages.map((p) => ({ page_no: p.pageNo, title: p.title ?? "", text: p.text })),
    { filename: asset.filename, maxInputTokens: maxTokens },
  );
  // 후보 저장과 상태 전환은 한 트랜잭션: 작업이 중간에 죽어 재시도돼도 후보가 두 번 쌓이지 않는다
  await db.$transaction(async (tx) => {
    if (r.drafts.length) {
      await tx.qaCandidate.createMany({
        data: r.drafts.map((d) => ({
          assetId,
          pageNo: d.source_page,
          question: d.question,
          answer: d.answer,
          category: d.category,
          confidence: d.confidence,
          needsValidityTag: d.needs_validity_tag,
          validityHints: d.validity_hints,
          maskHints: d.mask_hints,
          ...suggestMeta(d.question, d.answer, d.category),
        })),
      });
    }
    await tx.asset.update({ where: { id: assetId }, data: { status: "decomposed" } });
  });
  return r;
}

/** 직접 들여오기 (R1-4, R2-15): 76문항 매핑 md. AI 없이 동작. */
export async function importQa76(absPath: string) {
  const doc = await importQaMarkdown(absPath);
  const entities = await loadEntities();
  const assetId = randomUUID();
  const key = assetKey(currentContext().tenantId, assetId, path.basename(absPath));
  await getStore().put(key, fs.readFileSync(absPath));
  const asset = await db.asset.create({
    data: {
      id: assetId,
      s3Key: key,
      filename: safeFileName(path.basename(absPath)),
      kind: "md",
      uploadedBy: OPERATOR,
      status: "decomposed",
      pageCount: 8,
      docDate: new Date(doc.doc_date),
    },
  });
  await db.assetPage.createMany({
    data: Array.from(new Set(doc.items.map((i) => i.chapter))).map((ch) => ({
      assetId: asset.id,
      pageNo: ch,
      title: doc.items.find((i) => i.chapter === ch)?.chapter_name ?? null,
      text: doc.items.filter((i) => i.chapter === ch).map((i) => `Q${i.q_nums.join(",")} ${i.verdict} ${i.answer}`).join("\n"),
    })),
  });
  await db.qaCandidate.createMany({
    data: doc.items.map((i) => {
      // Silver 정제: 내부 작업 문서 표기(덱 05장, 운영 p10 …)를 걷어내고, 원문과 제거한 토큰은 meta에 남긴다 (2026-10-17)
      const rawAnswer = i.answer + (i.notes.length ? `\n\n(${i.notes.join("; ")})` : "");
      const cleaned = stripInternalRefs(rawAnswer);
      const full = `${i.question}\n${cleaned.text}`;
      const validity = findValidityHints(full);
      return {
        assetId: asset.id,
        pageNo: i.chapter,
        question: i.question,
        answer: cleaned.text,
        category: i.category,
        confidence: i.status === "review" ? 0.9 : 0.3,
        needsValidityTag: validity.length > 0,
        validityHints: validity,
        maskHints: findMaskHints(full, entities),
        ...suggestMeta(i.question, cleaned.text, i.category),
        meta: {
          qNums: i.q_nums, chapter: i.chapter, verdict: i.verdict, originalLabel: i.question, draftBy: null,
          rawAnswer: cleaned.removed.length ? rawAnswer : undefined,
          internalRefsRemoved: cleaned.removed.length ? cleaned.removed : undefined,
        },
      };
    }),
  });
  return { assetId: asset.id, rows: doc.items.length, review: doc.items.filter((i) => i.status === "review").length };
}
