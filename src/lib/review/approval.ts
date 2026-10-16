import { prisma } from "../db";
import { OPERATOR } from "../operator";
import { resolveOfficialRefs } from "../ask/official";
import { checkApprovalGates, isBulkEligible } from "./gates";

/** Silver → Gold. 승인은 사람만 호출한다. DB 트리거가 app.role을 한 번 더 검사한다 (P2). */
export async function approveCandidate(
  id: string,
  edits: { question: string; answer: string; category: string; validFrom: string | null; maskConfirmed: boolean; validityConfirmed: boolean; officialRefs?: string[] },
) {
  const c = await prisma.qaCandidate.findUniqueOrThrow({ where: { id }, include: { asset: true } });
  const blocked = checkApprovalGates({ status: c.status, needsValidityTag: c.needsValidityTag }, edits);
  if (blocked) throw new Error(blocked);

  const validFrom = edits.validFrom ? new Date(edits.validFrom) : c.asset.docDate;
  // F1-33: 76문항 건은 저장된 원 문항 번호(meta)로 공식 근거 코드를 역매핑한다. 그 외는 검수자가 적은 코드만.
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

/** R2-13: 파일 단위 일괄 승인. 대상 선별은 isBulkEligible이 한다. */
export async function bulkApprove(assetId: string) {
  const pending = await prisma.qaCandidate.findMany({ where: { assetId, status: "pending" } });
  let ok = 0, skipped = 0;
  for (const c of pending) {
    if (!isBulkEligible(c)) {
      skipped++;
      continue;
    }
    try {
      await approveCandidate(c.id, { question: c.question, answer: c.answer, category: c.category ?? "기능", validFrom: null, maskConfirmed: true, validityConfirmed: true });
      ok++;
    } catch {
      skipped++; // 마지막 게이트(남은 마스킹 후보 재검사)에서 걸린 건은 건너뛴다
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
