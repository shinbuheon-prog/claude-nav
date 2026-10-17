import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkApprovalGates, classifyCandidate, hasPlaceholder, isBulkEligible, isValidIsoDate, PLACEHOLDER_QUESTION, type Classifiable, type GateCandidate, type GateEdits } from "../src/lib/review/gates";

// 승인 게이트 단위 테스트. DB 없이 돈다. 마스킹 사전(이름 목록)은 게이트에 인자로 넘기며, 가짜 고객사명 픽스처를 쓴다.
const ENTITIES = fs
  .readFileSync(path.resolve(__dirname, "fixtures/mask-entities.txt"), "utf8")
  .split(String.fromCharCode(10))
  .map((s) => s.trim())
  .filter((s) => s.length >= 2 && !s.startsWith("#"));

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
    const r = checkApprovalGates(pending, { ...ok, question: "가나다상사는 어떤 플랜을 쓰나요?" }, ENTITIES);
    expect(checkApprovalGates(pending, { ...ok, question: "가나다상사는 어떤 플랜을 쓰나요?" })).toBeNull(); // 사전을 넘기지 않으면(사전 비어 있음) 고객사명은 잡히지 않는다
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

describe("승인 게이트: FAQ 메타 (RV-43)", () => {
  it("허용 목록 안의 값이면 통과한다 (적용 플랜 미지정도 개별 승인에서는 허용)", () => {
    expect(checkApprovalGates(pending, { ...ok, articleType: "how_to", audience: "admin", appliesTo: ["team", "enterprise"] })).toBeNull();
    expect(checkApprovalGates(pending, { ...ok, articleType: "faq", audience: "both", appliesTo: [] })).toBeNull();
  });
  it("모르는 값은 막는다", () => {
    expect(checkApprovalGates(pending, { ...ok, articleType: "essay" })).toContain("문서 유형");
    expect(checkApprovalGates(pending, { ...ok, audience: "guest" })).toContain("대상");
    expect(checkApprovalGates(pending, { ...ok, appliesTo: ["free"] })).toContain("적용 플랜");
  });
  it("메타를 보내지 않으면 검사하지 않는다 (기존 호출 호환)", () => {
    expect(checkApprovalGates(pending, ok)).toBeNull();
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

describe("검수 묶음 분류와 일괄 승인 대상 (R2-13)", () => {
  const clean: Classifiable = {
    status: "pending",
    needsValidityTag: false,
    question: "플랜은 어떻게 다른가요?",
    answer: "활용 기능은 거의 동일하고, 차이는 통제 기능입니다.",
    maskHints: [],
    confidence: 0.9,
    meta: { verdict: "✅", qNums: [18] },
    appliesTo: ["enterprise"],
  };
  it("확정된 즉답이고 플래그가 없으면 일괄 승인 대상이다", () => {
    expect(classifyCandidate(clean)).toBe("bulk");
    expect(isBulkEligible(clean)).toBe(true);
    expect(isBulkEligible({ ...clean, maskHints: null, meta: null })).toBe(true); // AI 분해 후보는 meta가 없을 수 있다
  });
  it("시효 플래그, 마스킹 후보, 미복원 질문은 개별 확인으로 보낸다", () => {
    expect(classifyCandidate({ ...clean, needsValidityTag: true })).toBe("check");
    expect(classifyCandidate({ ...clean, maskHints: [{ type: "email", value: "a@b.co" }] })).toBe("check");
    expect(classifyCandidate({ ...clean, question: `${PLACEHOLDER_QUESTION} Q5` })).toBe("check");
  });
  it("확정되지 않은 문구가 답에 있으면 개별 확인으로 보낸다", () => {
    for (const a of ["증액 승인 흐름은 조건 확인 중입니다.", "수치는 내부 확인 후 회신", "아직 미확정입니다.", "확인 필요"]) {
      expect(classifyCandidate({ ...clean, answer: a })).toBe("check");
    }
  });
  it("신뢰도가 낮거나 없으면 개별 확인으로 보낸다", () => {
    expect(classifyCandidate({ ...clean, confidence: 0.79 })).toBe("check");
    expect(classifyCandidate({ ...clean, confidence: null })).toBe("check");
    expect(classifyCandidate({ ...clean, confidence: 0.8 })).toBe("bulk");
  });
  it("적용 플랜이 미지정이면 개별 확인으로 보낸다 (RV-44)", () => {
    expect(classifyCandidate({ ...clean, appliesTo: [] })).toBe("check");
    expect(isBulkEligible({ ...clean, appliesTo: [] })).toBe(false);
    expect(classifyCandidate({ ...clean, appliesTo: ["all"] })).toBe("bulk");
  });
  it("보류 판정은 적용 플랜이 비어 있어도 보류로 남는다", () => {
    expect(classifyCandidate({ ...clean, appliesTo: [], meta: { verdict: "🏢" } })).toBe("hold");
  });
  it("검수 메모가 있으면 일괄 승인에서 제외한다", () => {
    expect(classifyCandidate({ ...clean, meta: { verdict: "✅", reviewNote: "시효: 단가 포함" } })).toBe("check");
  });
  it("원본 판정이 즉답(✅)이 아니면 보류한다", () => {
    for (const v of ["🏢", "⏳", "📐"]) {
      expect(classifyCandidate({ ...clean, meta: { verdict: v } })).toBe("hold");
    }
  });
  it("메모가 반려·병합·재작성·내부 확인을 가리키면 보류한다", () => {
    for (const n of ["내부 산술 · 반려 권장", "Q22와 중복 — 병합 권장", "고객용 문장으로 재작성 필요", "화법 메모 — 다듬은 뒤 승인", "🏢 내부 확인 항목"]) {
      expect(classifyCandidate({ ...clean, meta: { verdict: "✅", reviewNote: n } })).toBe("hold");
    }
  });
  it("보류 판정은 다른 조건보다 먼저 적용된다", () => {
    expect(classifyCandidate({ ...clean, needsValidityTag: true, meta: { verdict: "🏢" } })).toBe("hold");
  });
  it("처리가 끝난 후보는 일괄 승인 대상이 아니다", () => {
    expect(isBulkEligible({ ...clean, status: "accepted" })).toBe(false);
  });
});
