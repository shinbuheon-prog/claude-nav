import { currentContext, db } from "../tenancy";
import { AiLimitError } from "../ai/types";
import { humanizeAiError } from "../ai/errors";
import { log } from "../log";
import { cacheKey } from "./normalize";
import { retrieveByIds, retrieveOfficialByIds, type Candidate } from "./retrieve";
import { renderAnswer } from "./answer";
import { composeNotice } from "./notice";
import { pickDirect, type FreshStage, type Tier } from "../trust";
import { pendingByContent } from "../docs/reconfirm";
import { engineFor, resolveEngineName } from "../answer/registry";
import { EngineUnavailableError, type AnswerEngine, type EngineContext } from "../answer/types";
import { buildCacheKey, groundSentences } from "../answer/validate";
import { registerOfficialCandidate } from "../answer/autocandidate";
import { relevantContext, renderContextBlock, tenantGlossaryTokens, type ContextRecord } from "../tenant/context";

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
  /** ADR-014 ③: official = 공식 문서 청크. url(#앵커)·발췌(최대 OFFICIAL_EXCERPT_CHARS)·헤딩 경로·문서 코드만 노출(전체 본문 없음, Q128) */
  kind?: "gold" | "official";
  url?: string;
  excerpt?: string;
  headingPath?: string;
  docCode?: string | null;
};
export type AskResult = {
  inquiryId: string;
  stage: "cached" | "faq_direct" | "generated" | "unanswerable" | "error";
  /** S1: 답한(또는 답하려던) 답변 엔진 */
  engine: string;
  answer: string;
  notice: string;
  /** 인용 출처 중 가장 낮은 등급 (RV-48). 인용이 없으면 null */
  tier: Tier | null;
  citations: Citation[];
  candidates: (Pick<Candidate, "contentId" | "title" | "score" | "simTitle" | "tokenRatio" | "recency"> & { kind?: "official" })[];
  tokensIn: number;
  tokensOut: number;
  usd: number;
  reason?: string;
  /** F11 (Q139): 이 답에 적용된 사내 컨텍스트(규칙·용어·결정). 인용·등급 대상이 아니라 별도 카드로 보인다 */
  context?: { id: string; kind: string; title: string; body: string }[];
};

const DIRECT_THRESHOLD = Number(process.env.ASK_DIRECT_THRESHOLD ?? 0.6);
const CONTEXT_N = Number(process.env.ASK_CONTEXT_N ?? 8);
const CACHE_HOURS = Number(process.env.ASK_CACHE_HOURS ?? 24);
const SEARCH_N = Number(process.env.ASK_SEARCH_N ?? 20);
/** Q124: 생성 컨텍스트 = Gold 최대 CONTEXT_N + 공식 청크 최대 OFFICIAL_CONTEXT_N, Gold 우선 */
const OFFICIAL_CONTEXT_N = Number(process.env.OFFICIAL_CONTEXT_N ?? 4);
const UNANSWERABLE_TEXT = "확인이 필요합니다. 담당자에게 전달했습니다.";

async function officialFor(codes: string[]) {
  if (!codes.length) return [];
  const docs = await db.officialDoc.findMany({ where: { code: { in: codes } } });
  return docs.map((d) => ({ code: d.code!, title: d.title, url: d.url }));
}

async function toCitations(cands: Candidate[]): Promise<Citation[]> {
  const out: Citation[] = [];
  for (const [i, c] of cands.entries()) {
    out.push({
      n: i + 1,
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
      ...(c.kind === "official" ? { kind: "official" as const, url: c.url, excerpt: c.excerpt, headingPath: c.headingPath, docCode: c.docCode ?? null } : {}),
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
  const gold = cit.filter((c) => c.kind !== "official"), official = cit.filter((c) => c.kind === "official");
  if (gold.length) {
    const pending = await pendingByContent(gold.map((c) => c.contentId));
    if (gold.some((c) => pending.has(c.contentId) !== !!c.reconfirmPending)) return true;
  }
  // Q127: 공식 문서가 바뀌면 청크가 새로 만들어져 옛 id가 사라진다 → 그 답의 캐시는 쓰지 않는다
  if (official.length) {
    const alive = await db.officialDocChunk.count({ where: { id: { in: official.map((c) => c.contentId) } } });
    if (alive < official.length) return true;
  }
  return false;
}

/** 안내 문구·전체 등급을 붙여 결과 객체를 만든다. */
function finish(base: Omit<AskResult, "notice" | "tier">, citations: Citation[], plan: string | null, context: ContextRecord[] = []): AskResult {
  const n = composeNotice(citations, plan);
  return { ...base, notice: n.notice, tier: n.tier, context: context.map((c) => ({ id: c.id, kind: c.kind, title: c.title, body: c.bodyMd })) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * F1-21 오케스트레이션 (S1 뒤): 엔진 선택 → 캐시 → 엔진 검색 → 수화 → 직반환 → 엔진 생성 → 공통 인용 검증 → 저장.
 * 엔진(own·storm·fake)은 검색·생성만 맡고(ADR-013), 캐시·직반환·검증·시효/등급·저장은 여기 공통이다. 엔진이 없거나 실패해도 다른 엔진으로 넘어가지 않는다(Q112).
 */
export async function ask(question: string, opts: { plan?: string | null } = {}): Promise<AskResult> {
  const plan = opts.plan || null;
  const ctx = currentContext();
  const engineName = await resolveEngineName(ctx.tenantId);
  // 플랜이 다르면 안내 문구와 후보 순서가 달라지고(RV-45), 엔진이 다르면 답이 달라지므로(Q114) 캐시도 나눈다
  const key = buildCacheKey(cacheKey(question), plan, engineName);
  // F11: 이 테넌트의 사내 컨텍스트(규칙·용어·결정)와 용어 사전 토큰. 테넌트가 없는(운영자) 호출은 빈 값
  const [ctxRecords, extraTokens] = await Promise.all([relevantContext(question), tenantGlossaryTokens(question)]);
  const contextBlock = renderContextBlock(ctxRecords);
  const since = new Date(Date.now() - CACHE_HOURS * 3600_000);
  const cached = await db.inquiry.findFirst({
    where: { cacheKey: key, status: "answered", createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
  });
  if (cached && !(await cacheIsStale((cached.citations as Citation[] | null) ?? []))) {
    const saved = await db.inquiry.create({
      data: { question, cacheKey: key, engine: engineName, answerMd: cached.answerMd, citations: cached.citations ?? undefined, stage: "cached", candidates: cached.candidates ?? undefined, status: "answered", tokensIn: 0, tokensOut: 0, costUsd: 0 },
    });
    const cit = (cached.citations as Citation[] | null) ?? [];
    return finish({ inquiryId: saved.id, stage: "cached", engine: engineName, answer: cached.answerMd ?? "", citations: cit, candidates: ((cached.candidates as AskResult["candidates"]) ?? []), tokensIn: 0, tokensOut: 0, usd: 0 }, cit, plan, ctxRecords);
  }

  let engine: AnswerEngine;
  try {
    engine = engineFor(engineName);
  } catch (e) {
    if (!(e instanceof EngineUnavailableError)) throw e;
    log.warn("answer.engine_unavailable", { engine: engineName });
    const r = await unanswerable(question, key, engineName, [], "engine_unavailable");
    await db.auditEvent.create({ data: { action: "inquiry.engine_unavailable", targetType: "inquiry", targetId: r.inquiryId, diff: { engine: engineName, reason: e.message.slice(0, 300) } } });
    return r;
  }
  const ectx: EngineContext = { tenantId: ctx.tenantId, plan, limit: SEARCH_N, extraTokens, contextBlock: contextBlock || undefined };

  // ① 엔진 검색 → 수화(현재 RLS 컨텍스트로 다시 읽기, Q109). 보이지 않는 id는 버린다. kind별로 읽는다(Q123): gold = contents, official = 공식 문서 청크
  let cands: Candidate[];
  let droppedHits = 0;
  try {
    const hits = await engine.search(question, ectx);
    const goldIds = hits.filter((h) => (h.kind ?? "gold") === "gold").map((h) => h.contentId);
    const officialIds = hits.filter((h) => h.kind === "official").map((h) => h.contentId);
    const [gold, official] = await Promise.all([retrieveByIds(question, goldIds, plan, extraTokens), retrieveOfficialByIds(question, officialIds, extraTokens)]);
    cands = [...gold, ...official]; // Gold 우선 (Q124)
    droppedHits = hits.length - cands.length;
  } catch (e) {
    return await errored(question, key, engineName, [], e);
  }
  const candidateLog = cands.map((c) => ({ contentId: c.contentId, title: c.title, score: round(c.score), simTitle: round(c.simTitle), tokenRatio: round(c.tokenRatio), recency: round(c.recency), ...(c.kind === "official" ? { kind: "official" as const } : {}) }));
  // 수화에서 빠진 id 수는 어느 결과에도 사유로 남긴다(STORM 되매핑 검증의 첫 안전망, Q109)
  const dropNote = droppedHits > 0 ? `dropped_hits:${droppedHits}` : undefined;
  const withDrop = (reason?: string) => (dropNote ? (reason ? `${reason} (${dropNote})` : dropNote) : reason);

  // ② 직반환: 제목이 충분히 비슷한 후보가 있으면 등급·시효·플랜 규칙으로 답을 하나 고른다 (RV-47·48)
  const contenders = cands.filter((c) => c.kind !== "official" && c.simTitle >= DIRECT_THRESHOLD); // 직반환은 Gold만 (Q123·Q125)
  const decision = pickDirect(contenders.map((c) => ({ contentId: c.contentId, body: c.bodyMd, tier: c.tier, validFrom: c.validFrom, appliesTo: c.appliesTo })), plan);
  if (decision.kind === "conflict") {
    // 같은 등급·같은 시효인데 답이 다르면 어느 쪽도 고르지 않고 미해결 큐로 보낸다
    return await unanswerable(question, key, engineName, candidateLog, withDrop(`conflict: ${decision.reason}`));
  }
  if (decision.kind === "direct") {
    const winner = cands.find((c) => c.contentId === decision.winner.contentId)!;
    const citations = await toCitations([winner]);
    const answer = `${winner.bodyMd} [1]`;
    const saved = await db.inquiry.create({ data: { question, cacheKey: key, engine: engineName, answerMd: answer, citations: citations as object[], stage: "faq_direct", candidates: candidateLog, status: "answered", tokensIn: 0, tokensOut: 0, costUsd: 0 } });
    return finish({ inquiryId: saved.id, stage: "faq_direct", engine: engineName, answer, citations, candidates: candidateLog, tokensIn: 0, tokensOut: 0, usd: 0, reason: dropNote }, citations, plan, ctxRecords);
  }

  // ③ 생성 (후보가 없거나 엔진의 생성 경로가 준비되지 않았으면 바로 미해결)
  const context = [...cands.filter((c) => c.kind !== "official").slice(0, CONTEXT_N), ...cands.filter((c) => c.kind === "official").slice(0, OFFICIAL_CONTEXT_N)];
  if (context.length === 0) return await unanswerable(question, key, engineName, candidateLog, withDrop("no_candidates"));
  const ready = engine.ready();
  if (!ready.ok) return await unanswerable(question, key, engineName, candidateLog, withDrop(ready.reason ?? "engine_not_ready"));
  try {
    const g = await engine.generate(question, context, ectx);
    if (g.unanswerable) return await unanswerable(question, key, engineName, candidateLog, withDrop(g.reason ?? "unanswerable"), g);
    // ④ 공통 인용 검증 (Q110): 수화된 후보 밖 id가 섞인 문장은 버린다. 어느 엔진이든 같은 규칙
    const allowed = new Set(context.map((c) => c.contentId));
    const v = groundSentences(g.sentences, allowed);
    if (!v.ok) return await unanswerable(question, key, engineName, candidateLog, withDrop(v.reason), g);
    const usedIds = [...new Set(v.sentences.flatMap((s) => s.cites))];
    const used = context.filter((c) => usedIds.includes(c.contentId));
    const citations = await toCitations(used);
    const numberOf = new Map(used.map((c, i) => [c.contentId, i + 1]));
    const answer = renderAnswer(v.sentences.map((s) => ({ text: s.text, cites: s.cites.map((id) => numberOf.get(id)!).sort((a, b) => a - b) })));
    const saved = await db.inquiry.create({
      data: { question, cacheKey: key, engine: engineName, answerMd: answer, citations: citations as object[], stage: "generated", candidates: candidateLog, status: "answered", tokensIn: g.tokensIn, tokensOut: g.tokensOut, costUsd: g.usd },
    });
    // ADR-014 ④: 공식 문서 발췌만 근거로 한 답(등급 D)은 Silver 후보로 자동 등록 → 검수 뒤 Gold. 실패해도 답변은 그대로 돌려준다
    if (citations.length && citations.every((c) => c.kind === "official")) {
      try {
        await registerOfficialCandidate({
          question, cacheKey: key, answer: v.sentences.map((s) => s.text).join(" "), inquiryId: saved.id, tenantId: ctx.tenantId,
          refs: used.map((c) => ({ code: c.docCode ?? null, headingPath: c.headingPath ?? c.title, url: c.url ?? "", docTitle: c.sourceRefs[0]?.filename ?? "" })),
        });
      } catch (e) {
        log.warn("auto_candidate.failed", { errorName: e instanceof Error ? e.name : "Error" });
      }
    }
    return finish({ inquiryId: saved.id, stage: "generated", engine: engineName, answer, citations, candidates: candidateLog, tokensIn: g.tokensIn, tokensOut: g.tokensOut, usd: g.usd, reason: dropNote }, citations, plan, ctxRecords);
  } catch (e) {
    // 한도에 닿으면 호출하지 않고 "확인 필요"로만 돌려보낸다(ADR-010). 오류가 아니라 정상 동작이다
    if (e instanceof AiLimitError) return await unanswerable(question, key, engineName, candidateLog, withDrop("ai_limit"));
    return await errored(question, key, engineName, candidateLog, e);
  }
}

async function unanswerable(question: string, key: string, engine: string, candidateLog: AskResult["candidates"], reason?: string, g?: { tokensIn: number; tokensOut: number; usd: number }): Promise<AskResult> {
  const saved = await db.inquiry.create({
    data: { question, cacheKey: key, engine, answerMd: UNANSWERABLE_TEXT, stage: "unanswerable", candidates: candidateLog, status: "needs_review", escalatedTo: "tenant_admin", tokensIn: g?.tokensIn ?? 0, tokensOut: g?.tokensOut ?? 0, costUsd: g?.usd ?? 0 },
  });
  return { inquiryId: saved.id, stage: "unanswerable", engine, answer: UNANSWERABLE_TEXT, notice: "", tier: null, citations: [], candidates: candidateLog, tokensIn: g?.tokensIn ?? 0, tokensOut: g?.tokensOut ?? 0, usd: g?.usd ?? 0, reason };
}

/** 엔진·제공자 예외: 미해결로 저장하고 사유를 감사에 남긴다. 다른 엔진으로 넘어가지 않는다(폴백 없음). */
async function errored(question: string, key: string, engine: string, candidateLog: AskResult["candidates"], e: unknown): Promise<AskResult> {
  const reason = humanizeAiError(e);
  const saved = await db.inquiry.create({ data: { question, cacheKey: key, engine, stage: "error", candidates: candidateLog, status: "needs_review", answerMd: null } });
  await db.auditEvent.create({ data: { action: "inquiry.error", targetType: "inquiry", targetId: saved.id, diff: { engine, reason: String(e).slice(0, 500) } } });
  return { inquiryId: saved.id, stage: "error", engine, answer: UNANSWERABLE_TEXT, notice: "", tier: null, citations: [], candidates: candidateLog, tokensIn: 0, tokensOut: 0, usd: 0, reason };
}
