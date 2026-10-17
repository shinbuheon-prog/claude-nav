import { prisma } from "../db";
import { OPERATOR } from "../operator";

/** RV-41·53~56: 재확인 상태 조회와 해소. 자동 해소는 없고, 사람이 호출해야만 바뀐다 (P2). */

export type ReconfirmGroup = {
  changeId: string;
  docCode: string | null;
  docTitle: string;
  docUrl: string;
  detectedAt: string;
  addedLines: number;
  removedLines: number;
  numberChanges: { added: string[]; removed: string[] };
  diffText: string;
  contents: { reconfirmId: string; contentId: string; title: string; revisionPending: boolean }[];
};

/** 대기(pending) 재확인을 변경 이벤트 단위로 묶는다. 최근 변경이 위 (RV-56). */
export async function listReconfirmGroups(): Promise<ReconfirmGroup[]> {
  const rows = await prisma.contentReconfirm.findMany({
    where: { status: "pending", content: { status: "published" } },
    include: { content: { select: { id: true, title: true } }, change: { include: { doc: true } } },
    orderBy: { createdAt: "desc" },
  });
  // 개정 후보가 이미 만들어진 FAQ는 표시해 둔다 (중복 생성 방지)
  const revs = await prisma.qaCandidate.findMany({ where: { status: "pending" }, select: { meta: true } });
  const revising = new Set(revs.map((r) => (r.meta as { supersedes?: string } | null)?.supersedes).filter(Boolean) as string[]);

  const groups = new Map<string, ReconfirmGroup>();
  for (const r of rows) {
    let g = groups.get(r.changeId);
    if (!g) {
      const nc = (r.change.numberChanges as { added?: string[]; removed?: string[] } | null) ?? {};
      g = {
        changeId: r.changeId,
        docCode: r.change.doc.code,
        docTitle: r.change.doc.title,
        docUrl: r.change.doc.url,
        detectedAt: r.change.detectedAt.toISOString(),
        addedLines: r.change.addedLines,
        removedLines: r.change.removedLines,
        numberChanges: { added: nc.added ?? [], removed: nc.removed ?? [] },
        diffText: r.change.diffText ?? "",
        contents: [],
      };
      groups.set(r.changeId, g);
    }
    g.contents.push({ reconfirmId: r.id, contentId: r.contentId, title: r.content.title, revisionPending: revising.has(r.contentId) });
  }
  return [...groups.values()].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
}

/** "재확인 필요"인 FAQ 수 (중복 제거). 홈 카드·탭 배지·대시보드가 쓴다. */
export async function pendingReconfirmCount(): Promise<number> {
  const rows = await prisma.contentReconfirm.findMany({ where: { status: "pending", content: { status: "published" } }, select: { contentId: true }, distinct: ["contentId"] });
  return rows.length;
}

/** FAQ id → 대기 중 재확인 건수. 검색·화면 표시용. */
export async function pendingByContent(contentIds?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.contentReconfirm.groupBy({ by: ["contentId"], where: { status: "pending", ...(contentIds ? { contentId: { in: contentIds } } : {}) }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.contentId, r._count._all]));
}

/**
 * RV-54: "영향 없음"으로 해소. valid_from(정보 기준일)은 그대로 두고 verified_at(마지막 확인일)만 해소 시점으로 올린다.
 * 같은 FAQ에 대기 행이 더 남아 있으면(다른 변경) verified_at은 올리지 않는다: 아직 확인하지 않은 변경이 있기 때문.
 */
export async function clearReconfirms(reconfirmIds: string[], note?: string) {
  if (!reconfirmIds.length) return { cleared: 0, verified: 0 };
  return prisma.$transaction(async (tx) => {
    const rows = await tx.contentReconfirm.findMany({ where: { id: { in: reconfirmIds }, status: "pending" } });
    const now = new Date();
    await tx.contentReconfirm.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: "cleared", clearedBy: OPERATOR, clearedAt: now, note: note?.trim() || null } });
    const contentIds = [...new Set(rows.map((r) => r.contentId))];
    let verified = 0;
    for (const contentId of contentIds) {
      const left = await tx.contentReconfirm.count({ where: { contentId, status: "pending" } });
      if (left === 0) {
        await tx.content.update({ where: { id: contentId }, data: { verifiedAt: now } });
        verified++;
      }
    }
    await tx.auditEvent.create({ data: { action: "reconfirm.clear", targetType: "content_reconfirm", diff: { ids: rows.map((r) => r.id), note: note ?? null, by: OPERATOR } } });
    return { cleared: rows.length, verified };
  });
}

/**
 * RV-55: 내용 수정이 필요하면 본문을 덮어쓰지 않고 개정 후보(Silver)를 만든다.
 * 후보가 일반 승인 게이트를 통과해 승인되면 approveCandidate가 이전 FAQ를 폐기·연결한다.
 */
export async function startRevision(contentId: string) {
  const c = await prisma.content.findUniqueOrThrow({ where: { id: contentId } });
  if (c.status !== "published") throw new Error("게시 중인 FAQ만 개정할 수 있습니다.");
  const existing = await prisma.qaCandidate.findFirst({ where: { status: "pending", meta: { path: ["supersedes"], equals: contentId } } });
  if (existing) return { candidateId: existing.id, created: false };

  const ref = Array.isArray(c.sourceRefs) ? (c.sourceRefs as { assetId: string; pageNo: number }[])[0] : undefined;
  const assetId = ref?.assetId ?? c.sourceAssetId;
  if (!assetId) throw new Error("원본 자산이 없는 FAQ는 개정 후보를 만들 수 없습니다.");
  const cand = await prisma.qaCandidate.create({
    data: {
      assetId,
      pageNo: ref?.pageNo ?? 0,
      question: c.title,
      answer: c.bodyMd,
      category: c.category,
      confidence: 0.7,
      articleType: c.articleType,
      audience: c.audience,
      appliesTo: c.appliesTo,
      meta: { supersedes: contentId, reviewNote: "공식 문서 변경에 따른 개정본 — 변경 내용을 대조해 답을 고친 뒤 승인", draftBy: null },
    },
  });
  await prisma.auditEvent.create({ data: { action: "reconfirm.start_revision", targetType: "qa_candidate", targetId: cand.id, diff: { supersedes: contentId } } });
  return { candidateId: cand.id, created: true };
}

/** RV-40: 이 FAQ가 인용한 공식 문서의 기준선(첫 수집)보다 먼저 쓰였는지. 맞으면 "기준선 이전 작성" 배지. */
export async function writtenBeforeBaseline(contents: { id: string; officialRefs: string[]; publishedAt: Date | null; createdAt: Date }[]): Promise<Set<string>> {
  const codes = [...new Set(contents.flatMap((c) => c.officialRefs))];
  if (!codes.length) return new Set();
  const docs = await prisma.officialDoc.findMany({ where: { code: { in: codes } }, select: { code: true, snapshots: { where: { isBaseline: true }, select: { fetchedAt: true }, take: 1 } } });
  const baseline = new Map(docs.map((d) => [d.code!, d.snapshots[0]?.fetchedAt ?? null]));
  const out = new Set<string>();
  for (const c of contents) {
    const wrote = c.publishedAt ?? c.createdAt;
    if (c.officialRefs.some((code) => { const b = baseline.get(code); return b && wrote < b; })) out.add(c.id);
  }
  return out;
}
