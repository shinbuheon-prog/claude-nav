import { db } from "../tenancy";
import { aiAvailable } from "../ai/provider";
import { AiLimitError } from "../ai/types";
import { humanizeAiError } from "../ai/errors";
import { cacheKey } from "./normalize";
import { retrieve, type Candidate } from "./retrieve";
import { generate, renderAnswer, validateCitations } from "./answer";
import { composeNotice } from "./notice";
import { pickDirect, type FreshStage, type Tier } from "../trust";
import { pendingByContent } from "../docs/reconfirm";

export type Citation = {
  n: number; contentId: string; title: string; filename?: string; pageNo?: number; validFrom: string | null;
  officialRefs: { code: string; title: string; url: string }[];
  /** RV-45: FAQ의 적용 플랜. 질문자 플랜과 다르면 안내 문구를 붙이는 데 쓴다. */
  appliesTo?: string[];
  /** RV-46~48·54·58·60 */
  tier?: Tier;
  fresh?: FreshStage;
  verifiedAt?: string | null;
  reconfirmPending?: boolean;
};
export type AskResult = {
  inquiryId: string;
  stage: "cached" | "faq_direct" | "generated" | "unanswerable" | "error";
  answer: string;
  notice: string;
  /** 인용 출처 중 가장 낮은 등급 (RV-48). 인용이 없으면 null */
  tier: Tier | null;
  citations: Citation[];
  candidates: Pick<Candidate, "contentId" | "title" | "score" | "simTitle" | "tokenRatio" | "recency">[];
  tokensIn: number;
  tokensOut: number;
  usd: number;
  reason?: string;
};

const DIRECT_THRESHOLD = Number(process.env.ASK_DIRECT_THRESHOLD ?? 0.6);
const CONTEXT_N = Number(process.env.ASK_CONTEXT_N ?? 8);
const CACHE_HOURS = Number(process.env.ASK_CACHE_HOURS ?? 24);
const UNANSWERABLE_TEXT = "확인이 필요합니다. 담당자에게 전달했습니다.";

async function officialFor(codes: string[]) {
  if (!codes.length) return [];
  const docs = await db.officialDoc.findMany({ where: { code: { in: codes } } });
  return docs.map((d) => ({ code: d.code!, title: d.title, url: d.url }));
}

async function toCitations(cands: Candidate[], numbers: number[]): Promise<Citation[]> {
  const out: Citation[] = [];
  for (const n of numbers) {
    const c = cands[n - 1];
    if (!c) continue;
    out.push({
      n,
      contentId: c.contentId,
      title: c.title,
      filename: c.sourceRefs[0]?.filename,
      pageNo: c.sourceRefs[0]?.pageNo,
      validFrom: c.validFrom,
      appliesTo: c.appliesTo,
      tier: c.tier,
      fresh: c.fresh,
      verifiedAt: c.verifiedAt,
      reconfirmPending: c.reconfirmPending,
      officialRefs: await officialFor(c.officialRefs),
    });
  }
  return out;
}

/**
 * 캐시된 답의 출처가 그사이 재확인 대기가 되었거나 해소되었으면 캐시를 쓰지 않고 새로 답한다 (RV-41·60).
 * 저장된 등급·안내 문구가 현재 상태와 어긋난 답을 24시간 동안 돌려주지 않기 위해서다.
 */
async function cacheIsStale(cit: Citation[]): Promise<boolean> {
  if (!cit.length) return false;
  const pending = await pendingByContent(cit.map((c) => c.contentId));
  return cit.some((c) => pending.has(c.contentId) !== !!c.reconfirmPending);
}

/** 안내 문구·전체 등급을 붙여 결과 객체를 만든다. */
function finish(base: Omit<AskResult, "notice" | "tier">, citations: Citation[], plan: string | null): AskResult {
  const n = composeNotice(citations, plan);
  return { ...base, notice: n.notice, tier: n.tier };
}

/** F1-21 오케스트레이션: 캐시 → 검색 → 직반환 → 생성 → 검증 → 저장 */
export async function ask(question: string, opts: { plan?: string | null } = {}): Promise<AskResult> {
  const plan = opts.plan || null;
  // 플랜이 다르면 안내 문구와 후보 순서가 달라지므로 캐시도 플랜별로 나눈다 (RV-45)
  const key = plan ? `${cacheKey(question)}:${plan}` : cacheKey(question);
  const since = new Date(Date.now() - CACHE_HOURS * 3600_000);
  const cached = await db.inquiry.findFirst({
    where: { cacheKey: key, status: "answered", createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
  });
  if (cached && !(await cacheIsStale((cached.citations as Citation[] | null) ?? []))) {
    const saved = await db.inquiry.create({
      data: { question, cacheKey: key, answerMd: cached.answerMd, citations: cached.citations ?? undefined, stage: "cached", candidates: cached.candidates ?? undefined, status: "answered", tokensIn: 0, tokensOut: 0, costUsd: 0 },
    });
    const cit = (cached.citations as Citation[] | null) ?? [];
    return finish({ inquiryId: saved.id, stage: "cached", answer: cached.answerMd ?? "", citations: cit, candidates: ((cached.candidates as AskResult["candidates"]) ?? []), tokensIn: 0, tokensOut: 0, usd: 0 }, cit, plan);
  }

  const cands = await retrieve(question, 20, plan);
  const candidateLog = cands.map((c) => ({ contentId: c.contentId, title: c.title, score: round(c.score), simTitle: round(c.simTitle), tokenRatio: round(c.tokenRatio), recency: round(c.recency) }));

  // ② 직반환: 제목이 충분히 비슷한 후보가 있으면 등급·시효·플랜 규칙으로 답을 하나 고른다 (RV-47·48)
  const contenders = cands.filter((c) => c.simTitle >= DIRECT_THRESHOLD);
  const decision = pickDirect(contenders.map((c) => ({ contentId: c.contentId, body: c.bodyMd, tier: c.tier, validFrom: c.validFrom, appliesTo: c.appliesTo })), plan);
  if (decision.kind === "conflict") {
    // 같은 등급·같은 시효인데 답이 다르면 어느 쪽도 고르지 않고 미해결 큐로 보낸다
    return await unanswerable(question, key, candidateLog, `conflict: ${decision.reason}`);
  }
  if (decision.kind === "direct") {
    const winner = cands.find((c) => c.contentId === decision.winner.contentId)!;
    const citations = await toCitations([winner], [1]);
    const answer = `${winner.bodyMd} [1]`;
    const saved = await db.inquiry.create({ data: { question, cacheKey: key, answerMd: answer, citations: citations as object[], stage: "faq_direct", candidates: candidateLog, status: "answered", tokensIn: 0, tokensOut: 0, costUsd: 0 } });
    return finish({ inquiryId: saved.id, stage: "faq_direct", answer, citations, candidates: candidateLog, tokensIn: 0, tokensOut: 0, usd: 0 }, citations, plan);
  }

  // ③ 생성 (후보가 없거나 키가 없으면 바로 미해결)
  const ctx = cands.slice(0, CONTEXT_N);
  if (ctx.length === 0 || !aiAvailable()) {
    return await unanswerable(question, key, candidateLog, ctx.length === 0 ? "no_candidates" : "no_api_key");
  }
  try {
    const g = await generate(question, ctx);
    const v = validateCitations(g.out, ctx.length);
    if (!v.ok) {
      const r = await unanswerable(question, key, candidateLog, v.reason, g);
      return r;
    }
    const used = [...new Set(v.sentences.flatMap((s) => s.cites))].sort((a, b) => a - b);
    const citations = await toCitations(ctx, used);
    const answer = renderAnswer(v.sentences);
    const saved = await db.inquiry.create({
      data: { question, cacheKey: key, answerMd: answer, citations: citations as object[], stage: "generated", candidates: candidateLog, status: "answered", tokensIn: g.tokensIn, tokensOut: g.tokensOut, costUsd: g.usd },
    });
    return finish({ inquiryId: saved.id, stage: "generated", answer, citations, candidates: candidateLog, tokensIn: g.tokensIn, tokensOut: g.tokensOut, usd: g.usd }, citations, plan);
  } catch (e) {
    // 한도에 닿으면 호출하지 않고 "확인 필요"로만 돌려보낸다(ADR-010). 오류가 아니라 정상 동작이다
    if (e instanceof AiLimitError) return await unanswerable(question, key, candidateLog, "ai_limit");
    const reason = humanizeAiError(e);
    const saved = await db.inquiry.create({ data: { question, cacheKey: key, stage: "error", candidates: candidateLog, status: "needs_review", answerMd: null } });
    await db.auditEvent.create({ data: { action: "inquiry.error", targetType: "inquiry", targetId: saved.id, diff: { reason: String(e).slice(0, 500) } } });
    return { inquiryId: saved.id, stage: "error", answer: UNANSWERABLE_TEXT, notice: "", tier: null, citations: [], candidates: candidateLog, tokensIn: 0, tokensOut: 0, usd: 0, reason };
  }
}

async function unanswerable(question: string, key: string, candidateLog: AskResult["candidates"], reason?: string, g?: { tokensIn: number; tokensOut: number; usd: number }): Promise<AskResult> {
  const saved = await db.inquiry.create({
    data: { question, cacheKey: key, answerMd: UNANSWERABLE_TEXT, stage: "unanswerable", candidates: candidateLog, status: "needs_review", escalatedTo: "tenant_admin", tokensIn: g?.tokensIn ?? 0, tokensOut: g?.tokensOut ?? 0, costUsd: g?.usd ?? 0 },
  });
  return { inquiryId: saved.id, stage: "unanswerable", answer: UNANSWERABLE_TEXT, notice: "", tier: null, citations: [], candidates: candidateLog, tokensIn: g?.tokensIn ?? 0, tokensOut: g?.tokensOut ?? 0, usd: g?.usd ?? 0, reason };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
