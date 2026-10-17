import { db } from "../tenancy";
import { OPERATOR } from "../operator";
import { resolveOfficialRefs } from "../ask/official";
import { checkApprovalGates, isBulkEligible } from "./gates";
import { normalizeMeta } from "./meta";
import { loadEntities } from "../mask/entities";

/** Silver → Gold. 승인은 사람만 호출한다. DB 트리거가 app.role을 한 번 더 검사한다 (P2). */
export async function approveCandidate(
  id: string,
  edits: { question: string; answer: string; category: string; validFrom: string | null; maskConfirmed: boolean; validityConfirmed: boolean; officialRefs?: string[]; articleType?: string; audience?: string; appliesTo?: string[] },
) {
  const c = await db.qaCandidate.findUniqueOrThrow({ where: { id }, include: { asset: true } });
  const blocked = checkApprovalGates({ status: c.status, needsValidityTag: c.needsValidityTag }, edits, await loadEntities());
  if (blocked) throw new Error(blocked);

  // RV-44: 승인 화면에서 확정한 값이 우선, 없으면 후보에 저장된 제안값
  const meta = normalizeMeta({ articleType: edits.articleType ?? c.articleType, audience: edits.audience ?? c.audience, appliesTo: edits.appliesTo ?? c.appliesTo });
  if (!meta.ok) throw new Error(meta.reason);
  // RV-55: 개정 후보면 이전 FAQ를 폐기·연결하고, 공식 근거와 태그를 이어받는다
  const supersedes = ((c.meta ?? {}) as { supersedes?: string }).supersedes;
  const prior = supersedes ? await db.content.findUniqueOrThrow({ where: { id: supersedes } }) : null;
  const validFrom = edits.validFrom ? new Date(edits.validFrom) : prior ? new Date() : c.asset.docDate;
  // F1-33: 76문항 건은 저장된 원 문항 번호(meta)로 공식 근거 코드를 역매핑한다. 그 외는 검수자가 적은 코드만.
  const officialRefs = prior && !(edits.officialRefs ?? []).length ? prior.officialRefs : await resolveOfficialRefs(c.question, c.pageNo, edits.officialRefs ?? [], c.meta);
  return db.$transaction(async (tx) => {
    // 역할은 요청 컨텍스트가 정한다(ADR-005). 여기서 역할을 올리지 않는다 — 게시는 DB 트리거가 사람 역할만 허용(P2).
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
        articleType: meta.value.articleType,
        audience: meta.value.audience,
        appliesTo: meta.value.appliesTo,
        sourceAssetId: c.assetId,
        publishedBy: OPERATOR,
        publishedAt: new Date(),
        verifiedAt: prior ? new Date() : null, // 개정본은 승인 시점에 공식 문서와 대조한 것으로 본다 (RV-54)
        tags: prior?.tags ?? [],
      },
    });
    if (prior) {
      await tx.content.update({ where: { id: prior.id }, data: { status: "retired", supersededBy: content.id } });
      await tx.contentReconfirm.updateMany({ where: { contentId: prior.id, status: "pending" }, data: { status: "superseded", clearedBy: OPERATOR, clearedAt: new Date() } });
      await tx.auditEvent.create({ data: { action: "content.supersede", targetType: "content", targetId: prior.id, diff: { by: content.id } } });
    }
    await tx.qaCandidate.update({ where: { id }, data: { status: "accepted", contentId: content.id, reviewedAt: new Date() } });
    await tx.auditEvent.create({ data: { action: "candidate.approve", targetType: "content", targetId: content.id, diff: { candidateId: id } } });
    return content;
  });
}

export async function rejectCandidate(id: string) {
  await db.qaCandidate.update({ where: { id }, data: { status: "rejected", reviewedAt: new Date() } });
  await db.auditEvent.create({ data: { action: "candidate.reject", targetType: "qa_candidate", targetId: id } });
}

/** R2-14 병합: 기존 Gold에 출처만 보탠다. 답은 기존 것을 유지. */
export async function mergeCandidate(id: string, contentId: string) {
  const c = await db.qaCandidate.findUniqueOrThrow({ where: { id }, include: { asset: true } });
  const target = await db.content.findUniqueOrThrow({ where: { id: contentId } });
  const refs = Array.isArray(target.sourceRefs) ? (target.sourceRefs as unknown[]) : [];
  await db.$transaction(async (tx) => {
    await tx.content.update({ where: { id: contentId }, data: { sourceRefs: [...refs, { assetId: c.assetId, pageNo: c.pageNo, filename: c.asset.filename }] as object[] } });
    await tx.qaCandidate.update({ where: { id }, data: { status: "accepted", mergedIntoId: contentId, contentId, reviewedAt: new Date() } });
    await tx.auditEvent.create({ data: { action: "candidate.merge", targetType: "content", targetId: contentId, diff: { candidateId: id } } });
  });
}

/** R2-13: 파일 단위 일괄 승인. 대상 선별은 isBulkEligible이 한다. */
export async function bulkApprove(assetId: string) {
  const pending = await db.qaCandidate.findMany({ where: { assetId, status: "pending" } });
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
  return { ok, skipped, flaggedExcluded: await db.qaCandidate.count({ where: { assetId, status: "pending" } }) };
}

/**
 * RV-44: 적용 플랜이 미지정인 대기 후보에 사람이 고른 플랜을 일괄로 붙인다.
 * 값을 정하는 것은 운영자이고(이 함수는 승인하지 않는다), 붙은 뒤에야 일괄 승인 대상이 될 수 있다.
 */
export async function assignPlanToUnspecified(assetId: string, plan: string) {
  const meta = normalizeMeta({ articleType: "faq", audience: "both", appliesTo: [plan] });
  if (!meta.ok) throw new Error(meta.reason);
  const r = await db.qaCandidate.updateMany({ where: { assetId, status: "pending", appliesTo: { equals: [] } }, data: { appliesTo: meta.value.appliesTo } });
  await db.auditEvent.create({ data: { action: "candidate.assign_plan", targetType: "asset", targetId: assetId, diff: { plan, count: r.count } } });
  return r.count;
}

/** R2-14: 비슷한 기존 Q&A 상위 3건 (pg_trgm). */
export async function similarContents(question: string, limit = 3) {
  return db.$queryRaw<{ id: string; title: string; sim: number }[]>`
    SELECT id, title, similarity(title, ${question}) AS sim
    FROM contents
    WHERE status = 'published' AND type = 'faq'
    ORDER BY title <-> ${question}
    LIMIT ${limit}`;
}
