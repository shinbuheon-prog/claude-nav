import { findMaskHints } from "../masking";
import { hasPlaceholder } from "./classify";
import { normalizeMeta } from "./meta";

/**
 * 승인 게이트 (P2·P4: 문서가 아니라 장치로 막는다). DB를 읽지 않는 순수 함수라 테스트하기 쉽다.
 * 게이트를 통과하지 못하면 사람이 읽을 사유 문자열을, 통과하면 null을 돌려준다.
 * 검수 묶음 분류는 classify.ts에 있고, 사용처가 한 곳에서 가져올 수 있도록 여기서 다시 내보낸다.
 */
export { PLACEHOLDER_QUESTION, hasPlaceholder, classifyCandidate, isBulkEligible, bulkMinConfidence } from "./classify";
export type { Batch, Classifiable } from "./classify";

export type GateCandidate = { status: string; needsValidityTag: boolean };
export type GateEdits = {
  question: string;
  answer: string;
  validFrom: string | null;
  maskConfirmed: boolean;
  validityConfirmed: boolean;
  /** RV-43: 값이 주어졌을 때만 허용 목록을 검사한다. 미지정(빈 appliesTo)도 개별 승인에서는 허용 (RV-44). */
  articleType?: string;
  audience?: string;
  appliesTo?: string[];
};

/** YYYY-MM-DD 형식이면서 실제로 존재하는 날짜인지. */
export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 검사 순서는 사용자가 보는 오류 순서이므로 바꾸지 않는다. */
export function checkApprovalGates(c: GateCandidate, e: GateEdits, entities: readonly string[] = []): string | null {
  if (c.status !== "pending") return "이미 처리된 후보입니다.";
  if (!e.maskConfirmed) return "마스킹 확인 체크가 필요합니다.";
  if (c.needsValidityTag && !e.validityConfirmed) return "시효 정보 확인 체크가 필요합니다.";
  if (c.needsValidityTag && !e.validFrom) return "시효 정보가 있는 항목은 valid_from이 필요합니다.";
  if (e.validFrom && !isValidIsoDate(e.validFrom)) return "valid_from 날짜 형식이 올바르지 않습니다. YYYY-MM-DD로 입력하세요.";
  if (hasPlaceholder(e.question)) return "질문 문장을 먼저 복원하세요.";
  if (!e.question.trim() || !e.answer.trim()) return "질문과 답이 비어 있습니다.";
  if (e.articleType !== undefined || e.audience !== undefined || e.appliesTo !== undefined) {
    const m = normalizeMeta({ articleType: e.articleType ?? "faq", audience: e.audience ?? "both", appliesTo: e.appliesTo ?? [] });
    if (!m.ok) return m.reason;
  }
  const remaining = findMaskHints(`${e.question}\n${e.answer}`, entities);
  if (remaining.length) return `마스킹 후보가 남아 있습니다: ${remaining.map((h) => h.value).join(", ")}`;
  return null;
}
