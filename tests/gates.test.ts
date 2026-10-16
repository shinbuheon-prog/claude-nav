import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { checkApprovalGates, hasPlaceholder, isBulkEligible, isValidIsoDate, PLACEHOLDER_QUESTION, type GateCandidate, type GateEdits } from "../src/lib/review/gates";

// 승인 게이트 단위 테스트. DB 없이 돈다. 마스킹 사전은 가짜 고객사명 픽스처를 쓴다.
beforeAll(() => {
  process.env.MASK_ENTITIES_FILE = path.resolve(__dirname, "fixtures/mask-entities.txt");
});

const pending: GateCandidate = { status: "pending", needsValidityTag: false };
const flagged: GateCandidate = { status: "pending", needsValidityTag: true };
const ok: GateEdits = {
  question: "감사 로그는 어떤 플랜에서 제공되나요?",
  answer: "감사 로그는 Enterprise 플랜에서만 제공됩니다.",
  validFrom: null,
  maskConfirmed: true,
  validityConfirmed: false,
};

describe("승인 게이트: 통과 경로", () => {
  it("플래그 없는 후보는 확인 체크만 켜면 통과한다", () => {
    expect(checkApprovalGates(pending, ok)).toBeNull();
  });
  it("시효 플래그가 있어도 확인 체크와 valid_from을 갖추면 통과한다", () => {
    expect(checkApprovalGates(flagged, { ...ok, validityConfirmed: true, validFrom: "2026-09-29" })).toBeNull();
  });
});

describe("승인 게이트: 마스킹 확인", () => {
  it("확인 체크가 꺼져 있으면 막는다", () => {
    expect(checkApprovalGates(pending, { ...ok, maskConfirmed: false })).toBe("마스킹 확인 체크가 필요합니다.");
  });
  it("고객사명이 질문에 남아 있으면 막는다", () => {
    const r = checkApprovalGates(pending, { ...ok, question: "가나다상사는 어떤 플랜을 쓰나요?" });
    expect(r).toContain("마스킹 후보가 남아 있습니다");
    expect(r).toContain("가나다상사");
  });
  it("이메일이 답에 남아 있으면 막는다", () => {
    const r = checkApprovalGates(pending, { ...ok, answer: "문의는 someone@example.com 으로 주세요." });
    expect(r).toContain("someone@example.com");
  });
  it("전화번호가 답에 남아 있으면 막는다", () => {
    const r = checkApprovalGates(pending, { ...ok, answer: "전화는 02-6232-0222 입니다." });
    expect(r).toContain("마스킹 후보가 남아 있습니다");
  });
  it("담당자 호칭이 남아 있으면 막는다", () => {
    const r = checkApprovalGates(pending, { ...ok, answer: "김철수님께 먼저 전달하세요." });
    expect(r).toContain("김철수님");
  });
  it("마스킹을 마친 문장은 통과한다", () => {
    expect(checkApprovalGates(pending, { ...ok, question: "○○사는 어떤 플랜을 쓰나요?", answer: "[이메일]로 문의하세요." })).toBeNull();
  });
});

describe("승인 게이트: 시효", () => {
  it("시효 플래그가 있는데 확인 체크가 없으면 막는다", () => {
    expect(checkApprovalGates(flagged, { ...ok, validFrom: "2026-09-29" })).toBe("시효 정보 확인 체크가 필요합니다.");
  });
  it("시효 플래그가 있는데 valid_from이 없으면 막는다", () => {
    expect(checkApprovalGates(flagged, { ...ok, validityConfirmed: true, validFrom: null })).toBe("시효 정보가 있는 항목은 valid_from이 필요합니다.");
  });
  it("플래그가 없으면 valid_from 없이도 통과한다 (문서 날짜가 기본값)", () => {
    expect(checkApprovalGates(pending, { ...ok, validFrom: null })).toBeNull();
  });
  it("valid_from 형식이 틀리거나 없는 날짜면 막는다", () => {
    for (const bad of ["2026/09/29", "29-09-2026", "2026-13-01", "2026-02-30", "abc"]) {
      expect(checkApprovalGates(pending, { ...ok, validFrom: bad })).toContain("날짜 형식");
    }
  });
  it("날짜 판별: 실제 존재하는 날짜만 인정한다", () => {
    expect(isValidIsoDate("2026-09-29")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
  });
});

describe("승인 게이트: 질문 복원", () => {
  it("표식이 남은 질문은 막는다", () => {
    expect(checkApprovalGates(pending, { ...ok, question: `${PLACEHOLDER_QUESTION} Q26 · 보안 · 감사` })).toBe("질문 문장을 먼저 복원하세요.");
  });
  it("표식이 질문 중간에 있어도 막는다", () => {
    expect(hasPlaceholder(`앞말 ${PLACEHOLDER_QUESTION} 뒷말`)).toBe(true);
  });
  it("질문이나 답이 비어 있으면 막는다", () => {
    expect(checkApprovalGates(pending, { ...ok, question: "   " })).toBe("질문과 답이 비어 있습니다.");
    expect(checkApprovalGates(pending, { ...ok, answer: "" })).toBe("질문과 답이 비어 있습니다.");
  });
});

describe("승인 게이트: 상태와 검사 순서", () => {
  it("이미 처리된 후보는 다른 조건과 무관하게 막는다", () => {
    for (const status of ["accepted", "rejected"]) {
      expect(checkApprovalGates({ status, needsValidityTag: false }, ok)).toBe("이미 처리된 후보입니다.");
    }
  });
  it("여러 조건이 겹치면 상태, 마스킹 확인, 시효 확인, valid_from, 질문 복원 순으로 알린다", () => {
    const bad: GateEdits = { question: PLACEHOLDER_QUESTION, answer: "x", validFrom: null, maskConfirmed: false, validityConfirmed: false };
    expect(checkApprovalGates({ status: "accepted", needsValidityTag: true }, bad)).toBe("이미 처리된 후보입니다.");
    expect(checkApprovalGates(flagged, bad)).toBe("마스킹 확인 체크가 필요합니다.");
    expect(checkApprovalGates(flagged, { ...bad, maskConfirmed: true })).toBe("시효 정보 확인 체크가 필요합니다.");
    expect(checkApprovalGates(flagged, { ...bad, maskConfirmed: true, validityConfirmed: true })).toBe("시효 정보가 있는 항목은 valid_from이 필요합니다.");
    expect(checkApprovalGates(flagged, { ...bad, maskConfirmed: true, validityConfirmed: true, validFrom: "2026-09-29" })).toBe("질문 문장을 먼저 복원하세요.");
  });
});

describe("일괄 승인 대상 (R2-13)", () => {
  const clean = { status: "pending", needsValidityTag: false, question: "플랜은 어떻게 다른가요?", maskHints: [] as unknown };
  it("플래그가 없는 대기 후보만 포함한다", () => {
    expect(isBulkEligible(clean)).toBe(true);
    expect(isBulkEligible({ ...clean, maskHints: null })).toBe(true);
  });
  it("시효 플래그, 마스킹 후보, 미복원 질문, 처리 완료 건은 제외한다", () => {
    expect(isBulkEligible({ ...clean, needsValidityTag: true })).toBe(false);
    expect(isBulkEligible({ ...clean, maskHints: [{ type: "email", value: "a@b.co" }] })).toBe(false);
    expect(isBulkEligible({ ...clean, question: `${PLACEHOLDER_QUESTION} Q5` })).toBe(false);
    expect(isBulkEligible({ ...clean, status: "accepted" })).toBe(false);
  });
});
