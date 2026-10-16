import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db";
import { parseFile, importQaMarkdown, SUPPORTED } from "./parse";
import { decomposePages } from "../ai/decompose";
import { findMaskHints } from "../masking";
import { findValidityHints } from "../validity";
import { resolveOfficialRefs } from "../ask/official";

const OPERATOR = "cm_operator"; // v0 단일 사용자 (R1-6)

/** F1-34 ①: 미해결 질문에 운영자가 쓴 답을 Silver 후보로 보낸다. 출처는 "운영자 답변" 가상 자산. */
export async function inquiryToCandidate(inquiryId: string, answer: string, category: string) {
  const inq = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  let asset = await prisma.asset.findFirst({ where: { kind: "operator", filename: "운영자 답변(미해결 질문)" } });
  if (!asset) {
    asset = await prisma.asset.create({ data: { s3Key: "", filename: "운영자 답변(미해결 질문)", kind: "operator", uploadedBy: OPERATOR, status: "decomposed", docDate: new Date() } });
  }
  const full = `${inq.question}\n${answer}`;
  const validity = findValidityHints(full);
  const cand = await prisma.qaCandidate.create({
    data: {
      assetId: asset.id,
      pageNo: 0,
      question: inq.question,
      answer,
      category,
      confidence: 0.7,
      needsValidityTag: validity.length > 0,
      validityHints: validity,
      maskHints: findMaskHints(full),
    },
  });
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", resolution: { action: "to_candidate", targetId: cand.id, at: new Date().toISOString() } } });
  await prisma.auditEvent.create({ data: { action: "inquiry.to_candidate", targetType: "qa_candidate", targetId: cand.id, diff: { inquiryId } } });
  return cand.id;
}

/** F1-34 ②: 기존 FAQ에 연결. 질문 문장을 tags에 동의어로 보강한다. */
export async function inquiryLinkExisting(inquiryId: string, contentId: string) {
  const inq = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  const c = await prisma.content.findUniqueOrThrow({ where: { id: contentId } });
  const alias = inq.question.trim().slice(0, 120);
  await prisma.$transaction([
    prisma.content.update({ where: { id: contentId }, data: { tags: [...new Set([...c.tags, alias])] } }),
    prisma.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", answerMd: c.bodyMd, resolution: { action: "link_existing", targetId: contentId, at: new Date().toISOString() } } }),
    prisma.auditEvent.create({ data: { action: "inquiry.link_existing", targetType: "content", targetId: contentId, diff: { inquiryId } } }),
  ]);
}

/** F1-34 ③: 폐기 */
export async function inquiryDiscard(inquiryId: string, note: string) {
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", resolution: { action: "discard", note, at: new Date().toISOString() } } });
  await prisma.auditEvent.create({ data: { action: "inquiry.discard", targetType: "inquiry", targetId: inquiryId, diff: { note } } });
}

/** F1-35: 사람 판정 */
export async function setVerdict(inquiryId: string, verdict: "correct" | "incorrect" | "hold", note: string) {
  const before = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { verdict: true } });
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { verdict, verdictNote: note || null } });
  await prisma.auditEvent.create({ data: { action: "inquiry.verdict", targetType: "inquiry", targetId: inquiryId, diff: { from: before.verdict, to: verdict, by: OPERATOR } } });
}

export function uploadsDir() {
  const d = path.resolve(process.cwd(), process.env.INGEST_DIR ?? "./data/uploads");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** 1단계: 파일 → Asset + AssetPage (Bronze → Silver 입구). */
export async function registerAndParse(absPath: string) {
  const ext = path.extname(absPath).slice(1).toLowerCase();
  if (!(SUPPORTED as readonly string[]).includes(ext)) throw new Error(`지원하지 않는 형식: ${ext}`);
  if (!fs.existsSync(absPath)) throw new Error(`파일이 없습니다: ${absPath}`);

  // 원본은 읽기 전용(Domain Rule). 업로드 폴더로 사본을 만든다.
  const dest = path.join(uploadsDir(), `${Date.now()}_${path.basename(absPath)}`);
  fs.copyFileSync(absPath, dest);

  const asset = await prisma.asset.create({
    data: { s3Key: dest, filename: path.basename(absPath), kind: ext, uploadedBy: OPERATOR, status: "uploaded" },
  });
  try {
    const doc = await parseFile(dest);
    await prisma.$transaction([
      prisma.assetPage.createMany({
        data: doc.pages.map((p) => ({ assetId: asset.id, pageNo: p.page_no, title: p.title || null, text: p.text })),
      }),
      prisma.asset.update({
        where: { id: asset.id },
        data: { pageCount: doc.page_count, docDate: doc.doc_date ? new Date(doc.doc_date) : null, status: "parsed" },
      }),
    ]);
    return { assetId: asset.id, pages: doc.page_count };
  } catch (e) {
    await prisma.asset.update({ where: { id: asset.id }, data: { status: "failed", error: String(e) } });
    throw e;
  }
}

/** 2단계: Asset 페이지 → Q&A 후보 (Silver). AI 키가 필요하다. */
export async function decomposeAsset(assetId: string) {
  const asset = await prisma.asset.findUniqueOrThrow({ where: { id: assetId }, include: { pages: { orderBy: { pageNo: "asc" } } } });
  const maxTokens = Number(process.env.MAX_INPUT_TOKENS_PER_FILE ?? 200000);
  const r = await decomposePages(
    asset.pages.map((p) => ({ page_no: p.pageNo, title: p.title ?? "", text: p.text })),
    { filename: asset.filename, maxInputTokens: maxTokens },
  );
  if (r.drafts.length) {
    await prisma.qaCandidate.createMany({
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
      })),
    });
  }
  await prisma.asset.update({ where: { id: assetId }, data: { status: "decomposed" } });
  return r;
}

/** 직접 들여오기 (R1-4, R2-15): 76문항 매핑 md. AI 없이 동작. */
export async function importQa76(absPath: string) {
  const doc = await importQaMarkdown(absPath);
  const dest = path.join(uploadsDir(), `${Date.now()}_${path.basename(absPath)}`);
  fs.copyFileSync(absPath, dest);
  const asset = await prisma.asset.create({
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
  await prisma.assetPage.createMany({
    data: Array.from(new Set(doc.items.map((i) => i.chapter))).map((ch) => ({
      assetId: asset.id,
      pageNo: ch,
      title: doc.items.find((i) => i.chapter === ch)?.chapter_name ?? null,
      text: doc.items.filter((i) => i.chapter === ch).map((i) => `Q${i.q_nums.join(",")} ${i.verdict} ${i.answer}`).join("\n"),
    })),
  });
  await prisma.qaCandidate.createMany({
    data: doc.items.map((i) => {
      const full = `${i.question}\n${i.answer}`;
      const validity = findValidityHints(full);
      return {
        assetId: asset.id,
        pageNo: i.chapter,
        question: i.question,
        answer: i.answer + (i.notes.length ? `\n\n(${i.notes.join("; ")})` : ""),
        category: i.category,
        confidence: i.status === "review" ? 0.9 : 0.3,
        needsValidityTag: validity.length > 0,
        validityHints: validity,
        maskHints: findMaskHints(full),
        meta: { qNums: i.q_nums, chapter: i.chapter, verdict: i.verdict, originalLabel: i.question, draftBy: null },
      };
    }),
  });
  return { assetId: asset.id, rows: doc.items.length, review: doc.items.filter((i) => i.status === "review").length };
}

/** 승인(Gold 승격). 사람만 호출한다 — DB 트리거가 app.role을 검사한다 (P2). */
export async function approveCandidate(
  id: string,
  edits: { question: string; answer: string; category: string; validFrom: string | null; maskConfirmed: boolean; validityConfirmed: boolean; officialRefs?: string[] },
) {
  const c = await prisma.qaCandidate.findUniqueOrThrow({ where: { id }, include: { asset: true } });
  if (c.status !== "pending") throw new Error("이미 처리된 후보입니다.");
  if (!edits.maskConfirmed) throw new Error("마스킹 확인 체크가 필요합니다.");
  if (c.needsValidityTag && !edits.validityConfirmed) throw new Error("시효 정보 확인 체크가 필요합니다.");
  if (c.needsValidityTag && !edits.validFrom) throw new Error("시효 정보가 있는 항목은 valid_from이 필요합니다.");
  if (/\[질문 복원 필요\]/.test(edits.question)) throw new Error("질문 문장을 먼저 복원하세요.");
  const remaining = findMaskHints(`${edits.question}\n${edits.answer}`);
  if (remaining.length) throw new Error(`마스킹 후보가 남아 있습니다: ${remaining.map((h) => h.value).join(", ")}`);

  const validFrom = edits.validFrom ? new Date(edits.validFrom) : c.asset.docDate;
  // F1-33: 76문항 건은 저장된 원래 라벨(Q 번호)로 공식 근거 코드를 역매핑한다. 그 외는 검수자가 적은 코드만.
  const officialRefs = await resolveOfficialRefs(c.question, c.pageNo, edits.officialRefs ?? [], c.meta);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL app.role = 'cm_operator'`);
    const content = await tx.content.create({
      data: {
        tenantId: null, // 공용
        type: "faq",
        title: edits.question,
        bodyMd: edits.answer,
        category: edits.category,
        status: "published",
        scope: "tenant",
        validFrom,
        sourceRefs: [{ assetId: c.assetId, pageNo: c.pageNo, filename: c.asset.filename }],
        officialRefs,
        sourceAssetId: c.assetId,
        publishedBy: OPERATOR,
        publishedAt: new Date(),
        tags: [],
      },
    });
    await tx.qaCandidate.update({ where: { id }, data: { status: "accepted", contentId: content.id, reviewedAt: new Date() } });
    await tx.auditEvent.create({ data: { action: "candidate.approve", targetType: "content", targetId: content.id, diff: { candidateId: id } } });
    return content;
  });
}

export async function rejectCandidate(id: string) {
  await prisma.qaCandidate.update({ where: { id }, data: { status: "rejected", reviewedAt: new Date() } });
  await prisma.auditEvent.create({ data: { action: "candidate.reject", targetType: "qa_candidate", targetId: id } });
}

/** R2-14 병합: 기존 Gold에 출처만 보탠다. 답은 기존 것을 유지. */
export async function mergeCandidate(id: string, contentId: string) {
  const c = await prisma.qaCandidate.findUniqueOrThrow({ where: { id }, include: { asset: true } });
  const target = await prisma.content.findUniqueOrThrow({ where: { id: contentId } });
  const refs = Array.isArray(target.sourceRefs) ? (target.sourceRefs as unknown[]) : [];
  await prisma.$transaction([
    prisma.content.update({ where: { id: contentId }, data: { sourceRefs: [...refs, { assetId: c.assetId, pageNo: c.pageNo, filename: c.asset.filename }] as object[] } }),
    prisma.qaCandidate.update({ where: { id }, data: { status: "accepted", mergedIntoId: contentId, contentId, reviewedAt: new Date() } }),
    prisma.auditEvent.create({ data: { action: "candidate.merge", targetType: "content", targetId: contentId, diff: { candidateId: id } } }),
  ]);
}

/** R2-13: 파일 단위 일괄 승인. 플래그 있는 건은 제외하고, 질문 미복원 건도 제외한다. */
export async function bulkApprove(assetId: string) {
  const list = await prisma.qaCandidate.findMany({
    where: { assetId, status: "pending", needsValidityTag: false, NOT: { question: { contains: "[질문 복원 필요]" } } },
  });
  let ok = 0, skipped = 0;
  for (const c of list) {
    const hints = (c.maskHints as unknown[] | null) ?? [];
    if (hints.length) {
      skipped++;
      continue;
    }
    try {
      await approveCandidate(c.id, { question: c.question, answer: c.answer, category: c.category ?? "기능", validFrom: null, maskConfirmed: true, validityConfirmed: true });
      ok++;
    } catch {
      skipped++;
    }
  }
  return { ok, skipped, flaggedExcluded: await prisma.qaCandidate.count({ where: { assetId, status: "pending" } }) };
}

/** R2-14: 비슷한 기존 Q&A 상위 3건 (pg_trgm). */
export async function similarContents(question: string, limit = 3) {
  return prisma.$queryRaw<{ id: string; title: string; sim: number }[]>`
    SELECT id, title, similarity(title, ${question}) AS sim
    FROM contents
    WHERE status = 'published' AND type = 'faq'
    ORDER BY title <-> ${question}
    LIMIT ${limit}`;
}
