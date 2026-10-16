import { findMaskHints } from "../masking";

/**
 * 승인 게이트 (P2·P4: 문서가 아니라 장치로 막는다). DB를 읽지 않는 순수 함수라 테스트하기 쉽다.
 * 게이트를 통과하지 못하면 사람이 읽을 사유 문자열을, 통과하면 null을 돌려준다.
 */

/** 76문항 임포트가 원문에 없는 질문 자리에 넣는 표식. 이 문구가 남아 있으면 승인할 수 없다. */
export const PLACEHOLDER_QUESTION = "[질문 복원 필요]";

export type GateCandidate = { status: string; needsValidityTag: boolean };
export type GateEdits = {
  question: string;
  answer: string;
  validFrom: string | null;
  maskConfirmed: boolean;
  validityConfirmed: boolean;
};

export function hasPlaceholder(question: string): boolean {
  return question.includes(PLACEHOLDER_QUESTION);
}

/** YYYY-MM-DD 형식이면서 실제로 존재하는 날짜인지. */
export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 검사 순서는 사용자가 보는 오류 순서이므로 바꾸지 않는다. */
export function checkApprovalGates(c: GateCandidate, e: GateEdits): string | null {
  if (c.status !== "pending") return "이미 처리된 후보입니다.";
  if (!e.maskConfirmed) return "마스킹 확인 체크가 필요합니다.";
  if (c.needsValidityTag && !e.validityConfirmed) return "시효 정보 확인 체크가 필요합니다.";
  if (c.needsValidityTag && !e.validFrom) return "시효 정보가 있는 항목은 valid_from이 필요합니다.";
  if (e.validFrom && !isValidIsoDate(e.validFrom)) return "valid_from 날짜 형식이 올바르지 않습니다. YYYY-MM-DD로 입력하세요.";
  if (hasPlaceholder(e.question)) return "질문 문장을 먼저 복원하세요.";
  if (!e.question.trim() || !e.answer.trim()) return "질문과 답이 비어 있습니다.";
  const remaining = findMaskHints(`${e.question}\n${e.answer}`);
  if (remaining.length) return `마스킹 후보가 남아 있습니다: ${remaining.map((h) => h.value).join(", ")}`;
  return null;
}

/**
 * R2-13: 파일 단위 일괄 승인 대상. 시효 플래그, 마스킹 후보, 미복원 질문이 하나라도 있으면 제외한다.
 * 일괄 승인은 확인 체크를 자동으로 켜므로, 이 조건이 사람 확인을 대신하는 유일한 안전장치다.
 */
export function isBulkEligible(c: { status: string; needsValidityTag: boolean; question: string; maskHints: unknown }): boolean {
  if (c.status !== "pending") return false;
  if (c.needsValidityTag) return false;
  if (hasPlaceholder(c.question)) return false;
  const hints = Array.isArray(c.maskHints) ? c.maskHints : [];
  return hints.length === 0;
}
