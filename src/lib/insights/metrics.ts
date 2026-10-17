import { prisma } from "../db";
import { pendingByContent } from "../docs/reconfirm";
import { contentTier, freshness, type Tier } from "../trust";

/**
 * 지식 자산 현황 지표 (RV-49~52, 59, 61, 62). 값이 없는 지표는 키를 비우고 화면이 "집계 대기"로 보인다 (추정치 생성 금지, P5).
 * 일별 스냅샷에는 비율이 아니라 분자·분모(raw)를 저장해 추이를 나중에 어떤 식으로든 다시 계산할 수 있게 한다.
 */

// ───────── 순수 함수 ─────────

/** 분모가 0이면 null (집계 대기). */
export function ratio(n: number, d: number): number | null {
  return d > 0 ? n / d : null;
}

export const MIN_ACCURACY_SAMPLE = 5; // RV-62

/** 판정 정확도: 사람 판정(O/X) 표본만 쓴다. 보류는 제외. 표본이 5건 미만이면 값을 내지 않고 "표본 부족". */
export function accuracy(correct: number, incorrect: number): { value: number | null; sample: number; insufficient: boolean } {
  const sample = correct + incorrect;
  if (sample === 0) return { value: null, sample, insufficient: true };
  return { value: sample < MIN_ACCURACY_SAMPLE ? null : correct / sample, sample, insufficient: sample < MIN_ACCURACY_SAMPLE };
}

/** cacheKey에서 질문자 플랜 접미사(":team")를 떼어 같은 질문끼리 묶는다 (RV-61). */
export function questionKey(cacheKey: string | null, question: string): string {
  return (cacheKey ?? question).split(":")[0];
}

/** 서울 기준 날짜(YYYY-MM-DD). 일별 스냅샷 키. */
export function kstDay(now: Date): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

const ANSWERED = new Set(["faq_direct", "generated", "cached"]);
export const isAnsweredStage = (s: string | null) => !!s && ANSWERED.has(s);

// ───────── 집계 ─────────

export type Raw = {
  gold: number;
  goldNewThisWeek: number;
  goldByCategory: Record<string, number>;
  tiers: Record<Tier, number>;
  reconfirmPending: number;
  dueSoon: number;
  overdue: number;
  stale: number;
  inquiries30: number;
  provided30: number;
  verdictCorrect: number;
  verdictIncorrect: number;
  verdictHold: number;
  unresolvedTotal: number;
  unresolvedConverted: number;
  unresolvedCandidatePending: number;
  /** 76문항 매핑 문서에서 후보로 들어온 문항 번호 수와, 그중 게시된 FAQ로 이어진 수 (카테고리별) */
  chapter: Record<string, { total: number; covered: number }>;
  /** 공식 커버리지 (RV-50): docs:check 실행 시점에만 채워진다 */
  officialDenominator?: number;
  officialCited?: number;
};

export type Live = {
  raw: Raw;
  topCited: { contentId: string; title: string; count: number }[];
  topUnresolved: { question: string; count: number }[];
  answerTiers: Record<Tier, number>; // 최근 30일 답변의 전체 등급 분포
  officialAsOf: string | null;
};

type Cite = { contentId?: string; tier?: Tier };

export async function computeLive(now = new Date()): Promise<Live> {
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const since7 = new Date(now.getTime() - 7 * 86_400_000);

  // Gold
  const gold = await prisma.content.findMany({
    where: { status: "published", type: "faq" },
    select: { id: true, title: true, category: true, officialRefs: true, validFrom: true, verifiedAt: true, sourceAssetId: true, publishedAt: true },
  });
  const kinds = new Map((await prisma.asset.findMany({ where: { id: { in: gold.map((g) => g.sourceAssetId).filter(Boolean) as string[] } }, select: { id: true, kind: true } })).map((a) => [a.id, a.kind]));
  const pending = await pendingByContent(gold.map((g) => g.id));
  const tiers: Record<Tier, number> = { A: 0, B: 0, C: 0 };
  const goldByCategory: Record<string, number> = {};
  let dueSoon = 0, overdue = 0, stale = 0;
  for (const g of gold) {
    const p = (pending.get(g.id) ?? 0) > 0;
    tiers[contentTier({ officialRefs: g.officialRefs, sourceKind: g.sourceAssetId ? kinds.get(g.sourceAssetId) : null, reconfirmPending: p })]++;
    goldByCategory[g.category ?? "미분류"] = (goldByCategory[g.category ?? "미분류"] ?? 0) + 1;
    const f = freshness({ verifiedAt: g.verifiedAt, validFrom: g.validFrom, category: g.category, reconfirmPending: p, now });
    if (f.due === "soon") dueSoon++;
    if (f.due === "overdue") overdue++;
    if (f.stage === "stale") stale++;
  }
  const reconfirmPending = [...pending.values()].filter((n) => n > 0).length;

  // 장(카테고리)별 커버리지: 76문항 매핑 문서에서 들어온 후보의 원 문항 번호 기준
  const cands = await prisma.qaCandidate.findMany({ select: { category: true, status: true, meta: true, contentId: true } });
  const goldIds = new Set(gold.map((g) => g.id));
  const chapterNums: Record<string, { all: Set<number>; covered: Set<number> }> = {};
  for (const c of cands) {
    const qn = (c.meta as { qNums?: number[] } | null)?.qNums;
    if (!Array.isArray(qn) || !c.category) continue;
    const slot = (chapterNums[c.category] ??= { all: new Set(), covered: new Set() });
    for (const n of qn) {
      slot.all.add(n);
      if (c.status === "accepted" && c.contentId && goldIds.has(c.contentId)) slot.covered.add(n);
    }
  }
  const chapter: Raw["chapter"] = Object.fromEntries(Object.entries(chapterNums).map(([k, v]) => [k, { total: v.all.size, covered: v.covered.size }]));

  // 문의
  const inqs = await prisma.inquiry.findMany({ where: { createdAt: { gte: since30 } }, select: { stage: true, verdict: true, citations: true, cacheKey: true, question: true } });
  const inquiries30 = inqs.length;
  const provided30 = inqs.filter((i) => isAnsweredStage(i.stage)).length;
  const verdictAll = await prisma.inquiry.groupBy({ by: ["verdict"], where: { verdict: { not: null } }, _count: { _all: true } });
  const vc = (v: string) => verdictAll.find((x) => x.verdict === v)?._count._all ?? 0;

  const goldTitle = new Map(gold.map((g) => [g.id, g.title]));
  const citedCount = new Map<string, number>();
  const answerTiers: Record<Tier, number> = { A: 0, B: 0, C: 0 };
  const rank: Record<Tier, number> = { A: 3, B: 2, C: 1 };
  for (const i of inqs) {
    if (!isAnsweredStage(i.stage)) continue;
    const cites = (Array.isArray(i.citations) ? i.citations : []) as Cite[];
    for (const c of cites) if (c.contentId) citedCount.set(c.contentId, (citedCount.get(c.contentId) ?? 0) + 1);
    const ts = cites.map((c) => c.tier).filter((t): t is Tier => !!t);
    if (ts.length) answerTiers[ts.reduce((lo, t) => (rank[t] < rank[lo] ? t : lo))]++;
  }
  const topCited = [...citedCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([contentId, count]) => ({ contentId, title: goldTitle.get(contentId) ?? "(폐기·변경된 FAQ)", count }));

  // 미해결 (전체 기간): 같은 질문(정규화 키)끼리 묶고, 전환율은 해소 이력으로 계산
  const unresolved = await prisma.inquiry.findMany({ where: { stage: { in: ["unanswerable", "error"] } }, select: { question: true, cacheKey: true, resolution: true } });
  const groups = new Map<string, { question: string; count: number }>();
  for (const u of unresolved) {
    const k = questionKey(u.cacheKey, u.question);
    const g = groups.get(k);
    if (g) g.count++;
    else groups.set(k, { question: u.question, count: 1 });
  }
  const topUnresolved = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 10);
  const toCand = unresolved.map((u) => u.resolution as { action?: string; targetId?: string } | null).filter((r) => r?.action === "to_candidate" && r.targetId);
  const candStatus = new Map((await prisma.qaCandidate.findMany({ where: { id: { in: toCand.map((r) => r!.targetId!) } }, select: { id: true, status: true } })).map((c) => [c.id, c.status]));
  let converted = 0, candidatePending = 0;
  for (const u of unresolved) {
    const r = u.resolution as { action?: string; targetId?: string } | null;
    if (r?.action === "link_existing") converted++;
    else if (r?.action === "to_candidate" && r.targetId) {
      const st = candStatus.get(r.targetId);
      if (st === "accepted") converted++;
      else if (st === "pending") candidatePending++;
    }
  }

  // 공식 커버리지: 마지막 스냅샷 값 (RV-50·52)
  const recent = await prisma.insightSnapshot.findMany({ orderBy: { day: "desc" }, take: 60 });
  const lastOfficial = recent.find((r) => typeof (r.metrics as Partial<Raw>).officialDenominator === "number") ?? null;
  const om = (lastOfficial?.metrics ?? {}) as Partial<Raw>;

  return {
    raw: {
      gold: gold.length,
      goldNewThisWeek: gold.filter((g) => g.publishedAt && g.publishedAt >= since7).length,
      goldByCategory,
      tiers,
      reconfirmPending,
      dueSoon,
      overdue,
      stale,
      inquiries30,
      provided30,
      verdictCorrect: vc("correct"),
      verdictIncorrect: vc("incorrect"),
      verdictHold: vc("hold"),
      unresolvedTotal: unresolved.length,
      unresolvedConverted: converted,
      unresolvedCandidatePending: candidatePending,
      chapter,
      officialDenominator: om.officialDenominator,
      officialCited: om.officialCited,
    },
    topCited,
    topUnresolved,
    answerTiers,
    officialAsOf: lastOfficial ? lastOfficial.day.toISOString().slice(0, 10) : null,
  };
}
