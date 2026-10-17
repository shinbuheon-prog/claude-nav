/**
 * 검수 묶음 분류 (2026-10-17). 의존성이 없는 순수 규칙이라 Node 단독 스크립트에서도 그대로 쓴다.
 * 승인 게이트(gates.ts)와 역할이 다르다: 여기는 "어느 묶음으로 보낼지", 저쪽은 "이 승인을 통과시킬지"를 정한다.
 */

/** 76문항 임포트가 원문에 없는 질문 자리에 넣는 표식. 이 문구가 남아 있으면 승인할 수 없다. */
export const PLACEHOLDER_QUESTION = "[질문 복원 필요]";

export function hasPlaceholder(question: string): boolean {
  return question.includes(PLACEHOLDER_QUESTION);
}

/** bulk: 일괄 승인 대상 · check: 사람이 개별 확인 · hold: 보류 또는 반려 권장 */
export type Batch = "bulk" | "check" | "hold";

export type Classifiable = {
  status: string;
  needsValidityTag: boolean;
  question: string;
  answer: string;
  maskHints: unknown;
  confidence: number | null;
  meta: unknown;
  /** RV-44: 비어 있으면 "미지정". 일괄 승인에서 제외하고 사람이 플랜을 확정하게 한다. */
  appliesTo: string[];
};

/** 답 안에 "아직 확정 안 됨"을 뜻하는 문구가 있으면 사람이 봐야 한다. */
const UNSETTLED = /확인\s?중|확인 후 회신|미확정|확인 필요|내부 확인|시산|매니저 승인/;
/** 검수 메모가 처리 방향을 정해 둔 경우: 이 건은 그대로 올리지 않는다. */
const HOLD_NOTE = /반려|병합|재작성|다듬|내부 확인|승인 보류/;
/** 원본 자료가 "즉답 가능"으로 확정한 판정만 일괄 승인 대상이 될 수 있다. */
const CONFIRMED_VERDICT = "✅";

function metaOf(meta: unknown): { verdict?: string; reviewNote?: string } {
  return meta && typeof meta === "object" ? (meta as { verdict?: string; reviewNote?: string }) : {};
}

export function bulkMinConfidence(): number {
  const v = Number(process.env.BULK_MIN_CONFIDENCE);
  return Number.isFinite(v) && v > 0 ? v : 0.8;
}

/** 대기 후보를 세 묶음으로 나눈다. 일괄 승인 대상은 "사람 확인을 대신해도 되는 건"만이다. */
export function classifyCandidate(c: Classifiable): Batch {
  const m = metaOf(c.meta);
  // 보류: 원본이 즉답으로 확정하지 않았거나, 메모가 반려·병합·재작성을 가리킨다
  if (m.verdict && m.verdict !== CONFIRMED_VERDICT) return "hold";
  if (m.reviewNote && HOLD_NOTE.test(m.reviewNote)) return "hold";
  // 개별 확인: 플래그, 마스킹 후보, 미복원 질문, 확정되지 않은 문구, 낮은 신뢰도, 그 밖의 메모
  if (c.needsValidityTag) return "check";
  if (Array.isArray(c.maskHints) && c.maskHints.length > 0) return "check";
  if (hasPlaceholder(c.question)) return "check";
  if (c.appliesTo.length === 0) return "check";
  if (m.reviewNote) return "check";
  if (UNSETTLED.test(c.answer)) return "check";
  if (c.confidence == null || c.confidence < bulkMinConfidence()) return "check";
  return "bulk";
}

/**
 * R2-13: 파일 단위 일괄 승인 대상. 일괄 승인은 확인 체크를 자동으로 켜므로,
 * 이 분류가 사람 확인을 대신하는 유일한 안전장치다. 마지막 게이트(남은 마스킹 후보 재검사)는 승인 시점에 한 번 더 돈다.
 */
export function isBulkEligible(c: Classifiable): boolean {
  return c.status === "pending" && classifyCandidate(c) === "bulk";
}
