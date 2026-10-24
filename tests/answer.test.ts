import { describe, expect, it } from "vitest";
import { buildCacheKey, groundSentences } from "../src/lib/answer/validate";
import { ENGINE_KEY, engineFor, isEngineName, parseEngineName } from "../src/lib/answer/registry";
import { EngineUnavailableError } from "../src/lib/answer/types";
import { fakeEngine, setFakeEngineScenario } from "../src/lib/answer/fake";

/** S1 답변 엔진 추상화 — 순수 함수·레지스트리 (Q110·Q111·Q112·Q114). DB가 필요한 계약 테스트는 tests/answer.db.test.ts */
describe("Q110 공통 인용 검증기 groundSentences", () => {
  const allowed = new Set(["a", "b"]);
  it("수화 집합 밖 id가 하나라도 섞인 문장은 통째로 버린다", () => {
    const r = groundSentences([{ text: "하나", cites: ["a"] }, { text: "둘", cites: ["a", "zzz"] }, { text: "셋", cites: ["b"] }], allowed);
    expect(r.ok).toBe(true);
    expect(r.sentences.map((s) => s.text)).toEqual(["하나", "셋"]);
    expect(r.dropped).toBe(1);
  });
  it("인용 없는 문장·빈 문장은 버리고, 남는 것이 없으면 실패 사유 no_cited_sentences", () => {
    const r = groundSentences([{ text: "근거 없음", cites: [] }, { text: "  ", cites: ["a"] }], allowed);
    expect(r).toMatchObject({ ok: false, dropped: 2, reason: "no_cited_sentences" });
  });
  it("문자열이 아닌 인용(번호 등)은 허용하지 않는다", () => {
    const r = groundSentences([{ text: "x", cites: [1 as unknown as string] }], allowed);
    expect(r.ok).toBe(false);
  });
  it("같은 id를 두 번 인용하면 하나로 합친다", () => {
    const r = groundSentences([{ text: "x", cites: ["a", "a"] }], allowed);
    expect(r.sentences[0].cites).toEqual(["a"]);
  });
});

describe("Q114 캐시 키는 엔진을 포함한다", () => {
  it("엔진이 다르면 키가 다르다 · 플랜은 그 앞에", () => {
    expect(buildCacheKey("h", null, "own")).toBe("h:own");
    expect(buildCacheKey("h", "team", "own")).toBe("h:team:own");
    expect(buildCacheKey("h", "team", "storm")).not.toBe(buildCacheKey("h", "team", "own"));
  });
});

describe("Q111·Q112 레지스트리", () => {
  it("설정이 비면 own, 공백은 걷어내고, 알 수 없는 값은 그대로 내보낸다(조용히 own으로 가지 않는다)", () => {
    expect(ENGINE_KEY).toBe("answer.engine");
    expect(parseEngineName(null)).toBe("own");
    expect(parseEngineName(" storm ")).toBe("storm");
    expect(parseEngineName("foo")).toBe("foo");
    expect(isEngineName("foo")).toBe(false);
  });
  it("own은 항상, fake는 운영 밖에서만, storm은 어댑터 전이라 EngineUnavailableError, 알 수 없는 값도 같은 오류", () => {
    expect(engineFor("own").name).toBe("own");
    expect(engineFor("fake")).toBe(fakeEngine);
    expect(() => engineFor("storm")).toThrow(EngineUnavailableError);
    expect(() => engineFor("foo")).toThrow(/알 수 없는 답변 엔진/);
  });
  it("fake 시나리오는 테스트에서만 바꿀 수 있고, 기본 generate는 unanswerable", async () => {
    setFakeEngineScenario(null);
    expect(fakeEngine.ready()).toEqual({ ok: true });
    expect(await fakeEngine.search("q", { tenantId: null, plan: null, limit: 5 })).toEqual([]);
    expect((await fakeEngine.generate("q", [], { tenantId: null, plan: null, limit: 5 })).unanswerable).toBe(true);
    expect(await fakeEngine.purge("t")).toEqual({ deleted: 0 });
  });
});
