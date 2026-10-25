/**
 * 답변 신뢰도 표시의 순수 규칙 (RV-46~48, 54, 58~60). DB를 읽지 않는다.
 * 숫자 점수는 정렬에만 쓰고, 화면에는 등급(A·B·C)과 신선도 3단계만 보인다 (가짜 정밀도 방지, P5).
 */

// ───────── 등급 ─────────

/** ADR-014 ③ (Q125): D = 공식 문서 발췌만 근거로 한 답(당사 검수 전). 최저 등급 규칙에서 C 아래. 직반환 대상이 아니다. */
export type Tier = "A" | "B" | "C" | "D";
export const TIER_LABEL: Record<Tier, string> = { A: "A 공식 근거", B: "B 당사 검수", C: "C 운영자 작성", D: "D 공식 문서 발췌(검수 전)" };
export const TIER_RANK: Record<Tier, number> = { A: 3, B: 2, C: 1, D: 0 };

/**
 * RV-46: A = 공식 근거에 연결된 FAQ, B = 당사 검수(자료 기반)·공식 근거 없음, C = 운영자가 직접 쓴 답.
 * RV-60: 원문 변경이 확인되지 않은 동안(재확인 대기)은 A도 B로 낮춘다.
 */
export function contentTier(c: { officialRefs: string[]; sourceKind?: string | null; reconfirmPending?: boolean }): Tier {
  if (c.officialRefs.length > 0) return c.reconfirmPending ? "B" : "A";
  return c.sourceKind === "operator" ? "C" : "B";
}

/** RV-48: 답변 전체 등급은 인용 출처 중 가장 낮은 것. 모두 C면 onlyC(담당자 검수 전 경고), 모두 D면 onlyD(공식 문서 발췌만, Q125). */
export function answerTier(tiers: Tier[]): { tier: Tier | null; onlyC: boolean; onlyD: boolean } {
  if (!tiers.length) return { tier: null, onlyC: false, onlyD: false };
  const tier = tiers.reduce((lo, t) => (TIER_RANK[t] < TIER_RANK[lo] ? t : lo));
  return { tier, onlyC: tiers.every((t) => t === "C"), onlyD: tiers.every((t) => t === "D") };
}

// ───────── 신선도 ─────────

/** RV-58: 카테고리별 검토 주기(일). **추정값**이며 환경 변수 FRESHNESS_CYCLE_DAYS(JSON)로 덮어쓴다. */
export const DEFAULT_CYCLE_DAYS: Record<string, number> = { 과금: 60, 청구: 60, 기능: 90, 보안: 90, 이관: 90, 시트: 90, 계약구조: 180, 지원: 180 };
export const FALLBACK_CYCLE_DAYS = 90;
export const DUE_SOON_DAYS = 14; // RV-59

export function cycleDays(category: string | null | undefined, override: string | undefined = process.env.FRESHNESS_CYCLE_DAYS): number {
  let table = DEFAULT_CYCLE_DAYS;
  if (override) {
    try {
      const o = JSON.parse(override) as Record<string, number>;
      table = { ...DEFAULT_CYCLE_DAYS, ...Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v) && v > 0)) };
    } catch {
      /* 잘못된 JSON이면 기본값을 쓴다 */
    }
  }
  return (category && table[category]) || FALLBACK_CYCLE_DAYS;
}

/** 기준일: 마지막 확인일이 있으면 그것, 없으면 정보 기준일(valid_from). */
export function referenceDate(verifiedAt: Date | null | undefined, validFrom: Date | null | undefined): Date | null {
  return verifiedAt ?? validFrom ?? null;
}

export type FreshStage = "fresh" | "due" | "stale" | "unknown";
export const FRESH_LABEL: Record<FreshStage, string> = { fresh: "신선", due: "점검 시기", stale: "오래됨", unknown: "기준일 없음" };
export type DueState = "none" | "soon" | "overdue" | "unknown";

export type Freshness = {
  ratio: number | null; // 경과일 ÷ 주기
  stage: FreshStage;
  reviewDueAt: Date | null; // 기준일 + 주기 (RV-59)
  due: DueState;
};

/**
 * RV-58·59: 경과일÷주기의 연속값(ratio)과 3단계(<0.5 신선, <1 점검 시기, 그 이상 오래됨), 그리고 검토 기한.
 * 재확인 대기 중이면 단계는 항상 오래됨이다. 기준일이 없으면 추정하지 않고 unknown으로 둔다.
 */
export function freshness(args: { verifiedAt?: Date | null; validFrom?: Date | null; category?: string | null; reconfirmPending?: boolean; now?: Date; cycleOverride?: string }): Freshness {
  const now = args.now ?? new Date();
  const ref = referenceDate(args.verifiedAt, args.validFrom);
  const cycle = cycleDays(args.category, args.cycleOverride ?? process.env.FRESHNESS_CYCLE_DAYS);
  if (!ref) return { ratio: null, stage: args.reconfirmPending ? "stale" : "unknown", reviewDueAt: null, due: "unknown" };
  const ratio = Math.max(0, (now.getTime() - ref.getTime()) / 86_400_000) / cycle;
  const reviewDueAt = new Date(ref.getTime() + cycle * 86_400_000);
  const left = (reviewDueAt.getTime() - now.getTime()) / 86_400_000;
  const due: DueState = left < 0 ? "overdue" : left <= DUE_SOON_DAYS ? "soon" : "none";
  const stage: FreshStage = args.reconfirmPending ? "stale" : ratio < 0.5 ? "fresh" : ratio < 1 ? "due" : "stale";
  return { ratio, stage, reviewDueAt, due };
}

/** 정렬 가중(0~1): 막 확인했으면 1, 주기를 넘기면 0.5, 주기의 두 배를 넘기면 0. 기준일이 없으면 중립 0.5. */
export function freshnessScore(ratio: number | null): number {
  if (ratio == null) return 0.5;
  return Math.max(0, Math.min(1, 1 - ratio / 2));
}

// ───────── 직반환·충돌 (RV-47·48) ─────────

export type Contender = { contentId: string; body: string; tier: Tier; validFrom: string | null; appliesTo: string[] };

export type DirectDecision =
  | { kind: "direct"; winner: Contender }
  | { kind: "conflict"; reason: string }
  | { kind: "skip"; reason: "none" | "only_c" | "plan_variants" };

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const disjointPlans = (a: string[], b: string[]) => a.length > 0 && b.length > 0 && !a.includes("all") && !b.includes("all") && !a.some((p) => b.includes(p));

/**
 * 제목이 질문과 충분히 비슷한 후보(contenders)로 직반환 여부를 정한다.
 * - 본문이 같은 후보는 하나로 본다.
 * - 플랜별로 갈리는 변형(적용 플랜이 서로 겹치지 않음)은 충돌이 아니다. 질문자 플랜을 모르면 직반환하지 않고 생성 단계로 보낸다.
 * - 진짜 충돌은 등급이 높은 쪽, 같으면 valid_from이 최신인 쪽. 등급도 시효도 같으면 답하지 않는다 (RV-47).
 * - C 단독 근거는 직반환하지 않는다 (RV-48).
 * 입력은 점수 순으로 정렬되어 있어야 한다.
 */
export function pickDirect(contenders: Contender[], userPlan?: string | null): DirectDecision {
  let pool = contenders;
  if (!pool.length) return { kind: "skip", reason: "none" };
  // 질문자 플랜을 알면 다른 플랜 전용 FAQ는 후보에서 뺀다 (남는 게 없으면 원래 후보를 유지)
  if (userPlan) {
    const fit = pool.filter((c) => c.appliesTo.length === 0 || c.appliesTo.includes("all") || c.appliesTo.includes(userPlan));
    if (fit.length) pool = fit;
  }
  const distinct: Contender[] = [];
  // 본문이 같은 후보는 하나로 보되, 그중 등급이 가장 높은 쪽을 남긴다
  for (const c of pool) {
    const i = distinct.findIndex((d) => norm(d.body) === norm(c.body));
    if (i < 0) distinct.push(c);
    else if (TIER_RANK[c.tier] > TIER_RANK[distinct[i].tier]) distinct[i] = c;
  }

  if (distinct.length > 1) {
    const variants = distinct.some((a, i) => distinct.slice(i + 1).some((b) => disjointPlans(a.appliesTo, b.appliesTo)));
    if (variants) return { kind: "skip", reason: "plan_variants" };
    const sorted = [...distinct].sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || (b.validFrom ?? "").localeCompare(a.validFrom ?? ""));
    const [first, second] = sorted;
    if (first.tier === second.tier && (first.validFrom ?? "") === (second.validFrom ?? "")) return { kind: "conflict", reason: "같은 등급·같은 시효의 FAQ가 서로 다른 답을 냅니다." };
    distinct.splice(0, distinct.length, first);
  }
  const winner = distinct[0];
  if (winner.tier === "C") return { kind: "skip", reason: "only_c" };
  return { kind: "direct", winner };
}
