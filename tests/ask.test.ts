import { describe, expect, it } from "vitest";
import { cacheKey, normalizeQuestion, tokenize } from "../src/lib/ask/normalize";
import { validateCitations, renderAnswer, validityNotice } from "../src/lib/ask/answer";
import { scoreRow } from "../src/lib/ask/retrieve";
import { freshnessScore } from "../src/lib/trust";
import { codesForQuestion, parseQNums } from "../src/lib/ask/official";

// F1-37: 크레딧 없이도 검증할 수 있는 순수 함수들.

describe("F1-30 캐시 키 정규화", () => {
  it("공백·문장부호·끝 조사를 무시하고 같은 키를 낸다", () => {
    // 끝 조사·어미(나요)와 공백·문장부호·대소문자는 무시한다. 중간 조사("는")는 어순 보존을 위해 남긴다.
    expect(normalizeQuestion("감사 로그는 Team 플랜에도 있나요?")).toBe(normalizeQuestion("감사로그는 team 플랜에도 있"));
    expect(cacheKey("감사 로그는 Team 플랜에도 있나요?")).toBe(cacheKey("감사로그는 Team 플랜에도 있나요"));
  });
  it("어순이 다르면 다른 키", () => {
    expect(cacheKey("Team 플랜에 감사 로그가 있나요")).not.toBe(cacheKey("감사 로그가 Team 플랜에 있나요"));
  });
  it("토큰은 2자 이상, 중복 제거", () => {
    expect(tokenize("감사 로그 로그 a Team")).toEqual(["감사", "로그", "Team"]);
  });
});

describe("F1-22·29 인용 검증기", () => {
  it("후보 밖 번호가 섞인 문장은 통째로 버린다", () => {
    const v = validateCitations({ unanswerable: false, confidence: 0.8, sentences: [
      { text: "감사 로그는 Enterprise 전용입니다.", cites: [1] },
      { text: "Team에도 있습니다.", cites: [9] },
      { text: "근거 없는 문장.", cites: [] },
    ] }, 8);
    expect(v.ok).toBe(true);
    expect(v.sentences).toHaveLength(1);
    expect(v.dropped).toBe(2);
  });
  it("남는 문장이 없으면 실패", () => {
    expect(validateCitations({ unanswerable: false, confidence: 0.5, sentences: [{ text: "x", cites: [0] }] }, 8).ok).toBe(false);
    expect(validateCitations({ unanswerable: true, confidence: 0, sentences: [] }, 8).reason).toBe("unanswerable");
  });
  it("렌더링은 문장 뒤에 [n]을 붙인다", () => {
    expect(renderAnswer([{ text: "A.", cites: [1, 2] }])).toBe("A. [1][2]");
  });
});

describe("F1-28 시효 문구", () => {
  it("가장 이른 시효를 쓰고 단가 변경일 이전이면 경고", () => {
    expect(validityNotice(["2026-09-29", "2026-08-21"], "2026-09-16")).toBe("이 답은 2026-08-21 기준 정보입니다. 단가·한도는 재확인이 필요합니다.");
    expect(validityNotice(["2026-09-29"], "2026-09-16")).toBe("이 답은 2026-09-29 기준 정보입니다.");
    expect(validityNotice([null], "2026-09-16")).toBe("");
  });
});

describe("F1-31 후보 점수", () => {
  const now = new Date("2026-10-16");
  it("최신성은 검토 주기 대비 경과 비율의 연속값 0~1 (RV-58)", () => {
    expect(freshnessScore(0)).toBe(1);
    expect(freshnessScore(1)).toBe(0.5);
    expect(freshnessScore(2)).toBe(0);
    expect(freshnessScore(5)).toBe(0);
    expect(freshnessScore(null)).toBe(0.5);
  });
  it("가중합 = 제목 0.5 + 토큰 0.3 + 시효 0.2", () => {
    const c = scoreRow({ id: "x", title: "t", body_md: "b", category: null, valid_from: new Date("2026-10-16"), source_refs: [], official_refs: [], applies_to: [], sim_title: 1, hit: 2 }, 2, now);
    expect(c.score).toBeCloseTo(1.0, 3);
  });
  it("질문자 플랜은 순서에만 더한다: 맞으면 가산, 다르면 0, 후보는 빠지지 않는다 (RV-45)", () => {
    const base = { id: "x", title: "t", body_md: "b", category: null, valid_from: new Date("2026-10-16"), source_refs: [], official_refs: [], sim_title: 1, hit: 2 };
    const same = scoreRow({ ...base, applies_to: ["team"] }, 2, now, "team");
    const other = scoreRow({ ...base, applies_to: ["enterprise"] }, 2, now, "team");
    const none = scoreRow({ ...base, applies_to: [] }, 2, now, "team");
    expect(same.score).toBeGreaterThan(none.score);
    expect(none.score).toBeGreaterThan(other.score);
    expect(other.score).toBeCloseTo(1.0, 3); // 다른 플랜이어도 기본 점수는 그대로 남는다
    expect(scoreRow({ ...base, applies_to: ["enterprise"] }, 2, now).score).toBeCloseTo(1.0, 3); // 플랜 미설정이면 영향 없음
  });
});

describe("F1-33 공식 근거 역매핑", () => {
  const index = [{ code: "R-9", relatedQ: [26, 30] }, { code: "R-3", relatedQ: [50, 56, 57] }];
  it("라벨에서 Q 번호를 뽑는다", () => {
    expect(parseQNums("[질문 복원 필요] Q22,55 · 시트 · 계약")).toEqual([22, 55]);
  });
  it("관련 문항이 맞으면 그 코드, 없으면 장 폴백", () => {
    expect(codesForQuestion([26], 4, index)).toEqual(["R-9"]);
    expect(codesForQuestion([99], 4, index)).toEqual(["R-9", "R-10", "R-11", "P-1", "P-2", "P-3"]);
    expect(codesForQuestion([99], 1, index)).toEqual([]);
  });
});
