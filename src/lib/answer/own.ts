import { aiAvailable } from "../ai/provider";
import { generate as generateWithAi, validateCitations } from "../ask/answer";
import { retrieve, retrieveOfficial, type Candidate } from "../ask/retrieve";
import type { AnswerEngine, EngineContext, Generated, Hit } from "./types";

/**
 * own 어댑터 (S1-2): 지금까지의 검색·생성 코드를 그대로 감싼다. 동작은 리팩터 전과 같다(골든 잠금 비교로 확인).
 *  - search: pg_trgm 후보(점수·신호 포함). 본문은 공통 층이 다시 읽으므로 id·점수만 내보낸다.
 *  - generate: Sonnet 1회 호출(callStructured → 한도·계량) → 번호 검증(validateCitations) → 번호를 content id로 바꾼다.
 *  - sync/purge: Gold가 곧 자기 DB라 할 일이 없다.
 */
const OFFICIAL_SEARCH_N = Number(process.env.OFFICIAL_SEARCH_N ?? 8);

export const ownEngine: AnswerEngine = {
  name: "own",
  ready: () => (aiAvailable() ? { ok: true } : { ok: false, reason: "no_api_key" }),
  async search(question, ctx: EngineContext): Promise<Hit[]> {
    // Gold 후보 + 공식 문서 청크 후보(ADR-014 ③). 직반환·컨텍스트 배분은 공통 층이 kind로 가른다
    const extra = ctx.extraTokens ?? [];
    const [gold, official] = await Promise.all([retrieve(question, ctx.limit, ctx.plan, extra), retrieveOfficial(question, OFFICIAL_SEARCH_N, extra)]);
    const hit = (c: Candidate): Hit => ({ contentId: c.contentId, score: c.score, kind: c.kind ?? "gold", signals: { simTitle: c.simTitle, tokenRatio: c.tokenRatio, recency: c.recency } });
    return [...gold.map(hit), ...official.map(hit)];
  },
  async generate(question, candidates: Candidate[], ctx: EngineContext): Promise<Generated> {
    const g = await generateWithAi(question, candidates, ctx.contextBlock);
    const v = validateCitations(g.out, candidates.length);
    if (!v.ok) return { unanswerable: true, reason: v.reason, sentences: [], tokensIn: g.tokensIn, tokensOut: g.tokensOut, usd: g.usd };
    return {
      unanswerable: false,
      sentences: v.sentences.map((s) => ({ text: s.text, cites: s.cites.map((n) => candidates[n - 1].contentId) })),
      tokensIn: g.tokensIn,
      tokensOut: g.tokensOut,
      usd: g.usd,
    };
  },
  async sync() {},
  async purge() {
    return { deleted: 0 };
  },
};
