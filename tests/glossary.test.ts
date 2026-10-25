import { describe, expect, it } from "vitest";
import { expandQueryTerms, expandQuestion, KO_EN } from "../src/lib/ask/glossary";
import { latinOrQuery } from "../src/lib/ask/retrieve";

/** ADR-014 ⑤ A안: 한→영 검색어 사전 (순수 함수). 효과 측정은 npm run golden */
describe("expandQueryTerms", () => {
  it("조사가 붙어도 키를 찾고, 긴 키가 짧은 키를 가린다 (감사 로그 ⊃ 로그)", () => {
    const r = expandQueryTerms("감사 로그는 어떤 플랜에서 제공되나요?");
    expect(r.matched).toEqual(["감사 로그", "플랜"]);
    expect(r.terms).toEqual(expect.arrayContaining(["audit log", "plan"]));
    expect(r.matched).not.toContain("로그");
  });
  it("띄어쓰기가 달라도 맞는다 (감사로그)", () => {
    expect(expandQueryTerms("감사로그 내보내기").matched).toEqual(["감사 로그", "내보내기"]);
  });
  it("영어 약어만 있는 질문은 사전 없이 그대로", () => {
    const r = expandQuestion("SCIM deactivation");
    expect(r).toEqual({ text: "SCIM deactivation", extraTokens: [] });
  });
  it("리걸 홀드·비활성화·시트처럼 한국어만 있는 질문도 영문 검색어를 얻는다", () => {
    expect(expandQueryTerms("리걸 홀드를 걸면 대화 삭제는 어떻게 되나요?").terms).toEqual(expect.arrayContaining(["legal hold", "conversation", "delete"]));
    expect(expandQueryTerms("SCIM으로 비활성화된 구성원의 시트는 어떻게 되나요?").terms).toEqual(expect.arrayContaining(["deactivate", "member", "seat"]));
  });
  it("검색 입력은 원 질문 뒤에 영문 검색어를 붙인다, 중복 없음", () => {
    const r = expandQuestion("관리자가 로그를 내보내는 방법");
    expect(r.text.startsWith("관리자가 로그를 내보내는 방법 ")).toBe(true);
    expect(new Set(r.extraTokens).size).toBe(r.extraTokens.length);
  });
  it("사전에는 고객명·개인정보가 없고 값은 전부 영문 소문자다", () => {
    for (const [k, vs] of Object.entries(KO_EN)) {
      expect(k.trim().length).toBeGreaterThan(0);
      for (const v of vs) expect(v).toMatch(/^[a-z][a-z ]*$/);
    }
  });
});

describe("latinOrQuery: 전문검색 질의는 라틴 단어 OR", () => {
  it("한국어는 빼고 영문 단어만 OR로 묶는다, 조사가 붙은 약어도 잡는다", () => {
    expect(latinOrQuery("SCIM으로 비활성화된 구성원 deactivate member seat")).toBe("scim OR deactivate OR member OR seat");
    expect(latinOrQuery("감사 로그는 어떤 플랜")).toBe("zzznomatchzzz");
  });
});
