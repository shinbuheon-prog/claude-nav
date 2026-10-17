import fs from "node:fs";
import path from "node:path";
import { db } from "../tenancy";
import { OPERATOR } from "../operator";
import { parseFile, importQaMarkdown, SUPPORTED } from "./parse";
import { decomposePages } from "../ai/decompose";
import { findMaskHints } from "../masking";
import { findValidityHints } from "../validity";
import { stripInternalRefs } from "../internalRefs";
import { suggestMeta } from "../review/meta";

/** Bronze → Silver: 파일 등록, 페이지 파싱, AI 분해, 직접 들여오기. 승인은 review 모듈의 몫이다. */

export function uploadsDir() {
  // v0 로컬 전용(파일시스템). v1에서 S3로 대체되므로 번들 추적 대상에서 뺀다.
  const d = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.INGEST_DIR ?? "./data/uploads");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** 1단계: 파일 → Asset + AssetPage. */
export async function registerAndParse(absPath: string) {
  const ext = path.extname(absPath).slice(1).toLowerCase();
  if (!(SUPPORTED as readonly string[]).includes(ext)) throw new Error(`지원하지 않는 형식: ${ext}`);
  if (!fs.existsSync(absPath)) throw new Error(`파일이 없습니다: ${absPath}`);

  // 원본은 읽기 전용(Domain Rule). 업로드 폴더로 사본을 만든다.
  const dest = path.join(uploadsDir(), `${Date.now()}_${path.basename(absPath)}`);
  fs.copyFileSync(absPath, dest);

  const asset = await db.asset.create({
    data: { s3Key: dest, filename: path.basename(absPath), kind: ext, uploadedBy: OPERATOR, status: "uploaded" },
  });
  try {
    const doc = await parseFile(dest);
    await db.$transaction(async (tx) => {
      await tx.assetPage.createMany({
        data: doc.pages.map((p) => ({ assetId: asset.id, pageNo: p.page_no, title: p.title || null, text: p.text })),
      });
      await tx.asset.update({
        where: { id: asset.id },
        data: { pageCount: doc.page_count, docDate: doc.doc_date ? new Date(doc.doc_date) : null, status: "parsed" },
      });
    });
    return { assetId: asset.id, pages: doc.page_count };
  } catch (e) {
    await db.asset.update({ where: { id: asset.id }, data: { status: "failed", error: String(e) } });
    throw e;
  }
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
  const dest = path.join(uploadsDir(), `${Date.now()}_${path.basename(absPath)}`);
  fs.copyFileSync(absPath, dest);
  const asset = await db.asset.create({
    data: {
      s3Key: dest,
      filename: path.basename(absPath),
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
        maskHints: findMaskHints(full),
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
