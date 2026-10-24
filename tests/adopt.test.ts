import { describe, expect, it } from "vitest";
import { classifyCandidate, nextSerialCode, SERIAL_PREFIX } from "../src/lib/docs/adopt";

/** ADR-014 ① 채택 흐름의 순수 함수 (Q120). DB 흐름은 tests/adopt.db.test.ts */
describe("후보 자동 분류 제안 classifyCandidate", () => {
  it("Team and Enterprise plans · Identity management 구역은 제안", () => {
    expect(classifyCandidate({ title: "How do I add members?", section: "Team and Enterprise plans" }).suggested).toBe(true);
    expect(classifyCandidate({ title: "Configure SSO", section: "Identity management" }).suggested).toBe(true);
  });
  it("Cowork 구역은 관리자 키워드가 있을 때만 제안", () => {
    expect(classifyCandidate({ title: "Admin controls for Cowork", section: "Claude Cowork" }).suggested).toBe(true);
    expect(classifyCandidate({ title: "Getting started with Cowork", section: "Claude Cowork" }).suggested).toBe(false);
  });
  it("개인 플랜·모바일 앱 문서는 제안하지 않는다", () => {
    expect(classifyCandidate({ title: "Pro plan limits", section: "Team and Enterprise plans" })).toMatchObject({ suggested: false, reason: "개인 플랜·앱 문서" });
    expect(classifyCandidate({ title: "Using the iOS app", section: "Claude Cowork" }).suggested).toBe(false);
  });
});

describe("일련 코드 nextSerialCode", () => {
  it("비어 있으면 S-001, 기존 최댓값 + 1, 다른 체계(R·P·E) 코드는 무시", () => {
    expect(nextSerialCode([])).toBe(`${SERIAL_PREFIX}001`);
    expect(nextSerialCode(["R-18", "P-3", "S-007", "S-012", "E-2"])).toBe("S-013");
    expect(nextSerialCode(["S-x"])).toBe("S-001");
  });
});
