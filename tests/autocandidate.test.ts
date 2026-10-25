import { describe, expect, it } from "vitest";
import { dailyCap, decideRegister } from "../src/lib/answer/autocandidate";

/** ADR-014 ④ 자동 등록 판정 (Q126, 순수 함수). DB 흐름은 tests/official.db.test.ts */
describe("decideRegister", () => {
  it("출처가 없으면 등록하지 않는다", () => {
    expect(decideRegister({ todayCount: 0, dupToday: false, refs: 0 })).toBe("no_refs");
  });
  it("같은 정규화 질문은 하루 1회", () => {
    expect(decideRegister({ todayCount: 0, dupToday: true, refs: 1 })).toBe("dup_today");
  });
  it("하루 상한(기본 20)에 닿으면 멈춘다", () => {
    expect(dailyCap()).toBe(20);
    expect(decideRegister({ todayCount: 19, dupToday: false, refs: 1 })).toBeNull();
    expect(decideRegister({ todayCount: 20, dupToday: false, refs: 1 })).toBe("daily_cap");
    expect(decideRegister({ todayCount: 3, dupToday: false, refs: 1, cap: 3 })).toBe("daily_cap");
  });
});
