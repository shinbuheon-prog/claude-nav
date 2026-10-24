import type { Candidate } from "../ask/retrieve";
import type { AnswerEngine, EngineContext, Generated, Hit } from "./types";

/**
 * 시험용 fake 어댑터 (S1-4). 계약 테스트가 시나리오를 주입해 own과 같은 공통 층 규칙(수화·검증·폴백 없음·기록)을 확인한다.
 * 운영에서는 고를 수 없다(registry). 시나리오 설정은 테스트에서만.
 */
export type FakeEngineScenario = {
  ready?: { ok: boolean; reason?: string };
  hits?: Hit[] | ((question: string, ctx: EngineContext) => Hit[]);
  generated?: Generated | ((question: string, candidates: Candidate[], ctx: EngineContext) => Generated);
  throwOnSearch?: Error;
  throwOnGenerate?: Error;
  /** 호출 기록(폴백 없음 확인용) */
  calls?: string[];
};

let scenario: FakeEngineScenario = {};

export function setFakeEngineScenario(s: FakeEngineScenario | null) {
  if (!process.env.VITEST) throw new Error("setFakeEngineScenario는 테스트에서만 쓸 수 있습니다.");
  scenario = s ?? {};
}

const EMPTY: Generated = { unanswerable: true, reason: "unanswerable", sentences: [], tokensIn: 0, tokensOut: 0, usd: 0 };

export const fakeEngine: AnswerEngine = {
  name: "fake",
  ready: () => scenario.ready ?? { ok: true },
  async search(question, ctx) {
    scenario.calls?.push("search");
    if (scenario.throwOnSearch) throw scenario.throwOnSearch;
    const h = scenario.hits;
    return typeof h === "function" ? h(question, ctx) : (h ?? []);
  },
  async generate(question, candidates, ctx) {
    scenario.calls?.push("generate");
    if (scenario.throwOnGenerate) throw scenario.throwOnGenerate;
    const g = scenario.generated;
    return typeof g === "function" ? g(question, candidates, ctx) : (g ?? EMPTY);
  },
  async sync() {
    scenario.calls?.push("sync");
  },
  async purge() {
    scenario.calls?.push("purge");
    return { deleted: 0 };
  },
};
