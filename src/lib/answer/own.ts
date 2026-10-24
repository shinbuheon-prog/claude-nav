import { aiAvailable } from "../ai/provider";
import { generate as generateWithAi, validateCitations } from "../ask/answer";
import { retrieve, type Candidate } from "../ask/retrieve";
import type { AnswerEngine, EngineContext, Generated, Hit } from "./types";

/**
 * own 어댑터 (S1-2): 지금까지의 검색·생성 코드를 그대로 감싼다. 동작은 리팩터 전과 같다(골든 잠금 비교로 확인).
 *  - search: pg_trgm 후보(점수·신호 포함). 본문은 공통 층이 다시 읽으므로 id·점수만 내보낸다.
 *  - generate: Sonnet 1회 호출(callStructured → 한도·계량) → 번호 검증(validateCitations) → 번호를 content id로 바꾼다.
 *  - sync/purge: Gold가 곧 자기 DB라 할 일이 없다.
 */
export const ownEngine: AnswerEngine = {
  name: "own",
  ready: () => (aiAvailable() ? { ok: true } : { ok: false, reason: "no_api_key" }),
  async search(question, ctx: EngineContext): Promise<Hit[]> {
    const cands = await retrieve(question, ctx.limit, ctx.plan);
    return cands.map((c) => ({ contentId: c.contentId, score: c.score, signals: { simTitle: c.simTitle, tokenRatio: c.tokenRatio, recency: c.recency } }));
  },
  async generate(question, candidates: Candidate[]): Promise<Generated> {
    const g = await generateWithAi(question, candidates);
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
