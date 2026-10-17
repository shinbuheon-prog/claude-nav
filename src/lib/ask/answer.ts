import { assertBudget, getClient, MODELS, recordUsage } from "../ai/client";
import type { Candidate } from "./retrieve";

/** F1-29 생성 출력 스키마 */
export type GenOutput = { unanswerable: boolean; sentences: { text: string; cites: number[] }[]; confidence: number };
export type Validated = { ok: boolean; sentences: { text: string; cites: number[] }[]; dropped: number; reason?: string };

const SYSTEM = `당신은 클래스메소드코리아의 Claude Enterprise 도입지원 문의창구입니다.
규칙:
- 아래 번호가 붙은 FAQ 후보 안의 사실만으로 답합니다. 후보에 없는 사실·수치·기능은 쓰지 않습니다.
- 모든 문장에 근거가 된 후보 번호를 cites 배열로 붙입니다. 근거를 댈 수 없는 문장은 쓰지 않습니다.
- 후보가 질문과 맞지 않으면 unanswerable=true로 답하고 sentences는 비웁니다. 추측하지 않습니다.
- 한국어 경어체, 3~6문장. 단가·한도·모델명은 후보 문장 그대로 옮깁니다.`;

const TOOL = {
  name: "emit_answer",
  description: "출처 번호가 붙은 문장 목록으로 답을 제출한다.",
  input_schema: {
    type: "object" as const,
    properties: {
      unanswerable: { type: "boolean" },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      sentences: {
        type: "array",
        items: { type: "object", properties: { text: { type: "string" }, cites: { type: "array", items: { type: "integer" } } }, required: ["text", "cites"] },
      },
    },
    required: ["unanswerable", "confidence", "sentences"],
  },
};

export function buildContext(cands: Candidate[]): string {
  return cands
    .map((c, i) => `[${i + 1}] Q: ${c.title}\nA: ${c.bodyMd}${c.validFrom ? `\n(시효 ${c.validFrom})` : ""}`)
    .join("\n\n");
}

/** F1-32: 호출 1회. 후보 8건을 컨텍스트로 주고 모델이 인용 번호를 고른다. */
export async function generate(question: string, cands: Candidate[]): Promise<{ out: GenOutput; tokensIn: number; tokensOut: number; usd: number }> {
  assertBudget();
  const client = getClient();
  const msg = await client.messages.create({
    model: MODELS.answer,
    max_tokens: 800,
    system: SYSTEM,
    tools: [TOOL],
    tool_choice: { type: "tool", name: "emit_answer" },
    messages: [{ role: "user", content: `질문: ${question}\n\nFAQ 후보:\n${buildContext(cands)}` }],
  });
  const tool = msg.content.find((c) => c.type === "tool_use");
  const out = (tool && tool.type === "tool_use" ? tool.input : { unanswerable: true, sentences: [], confidence: 0 }) as GenOutput;
  const usd = recordUsage(MODELS.answer, msg.usage.input_tokens, msg.usage.output_tokens);
  return { out, tokensIn: msg.usage.input_tokens, tokensOut: msg.usage.output_tokens, usd };
}

/** F1-22·29 인용 검증기 (순수 함수, 단위 테스트 대상). 후보 밖 번호·빈 인용 문장은 버리고, 남는 문장이 없으면 실패. */
export function validateCitations(out: GenOutput, candidateCount: number): Validated {
  if (out.unanswerable) return { ok: false, sentences: [], dropped: 0, reason: "unanswerable" };
  const kept: { text: string; cites: number[] }[] = [];
  let dropped = 0;
  for (const s of out.sentences ?? []) {
    const text = (s.text ?? "").trim();
    const cites = [...new Set((s.cites ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= candidateCount))];
    const hadBad = (s.cites ?? []).some((n) => !Number.isInteger(n) || n < 1 || n > candidateCount);
    if (!text || cites.length === 0 || hadBad) {
      dropped++;
      continue; // 후보 밖 번호가 하나라도 섞인 문장은 통째로 버린다
    }
    kept.push({ text, cites });
  }
  if (kept.length === 0) return { ok: false, sentences: [], dropped, reason: "no_cited_sentences" };
  return { ok: true, sentences: kept, dropped };
}

export function renderAnswer(sentences: { text: string; cites: number[] }[]): string {
  return sentences.map((s) => `${s.text} ${s.cites.map((n) => `[${n}]`).join("")}`).join(" ");
}

/** 화면에 보일 날짜 정보. 문자열 하나(valid_from)만 줘도 된다. */
export type DateInfo = string | null | { validFrom: string | null; verifiedAt?: string | null };

/**
 * F1-28 시효 문구. 가장 이른 정보 기준일을 쓰고, 마지막 확인일(verified_at)이 있으면 함께 보인다 (RV-54).
 * 단가 변경일 이전이면 "재확인 필요"를 붙이되, 변경일 이후에 확인했다면 붙이지 않는다.
 */
export function validityNotice(items: DateInfo[], priceChangeDate = process.env.PRICE_CHANGE_DATE ?? "2026-09-16"): string {
  const rows = items
    .map((i) => (i !== null && typeof i === "object" ? { validFrom: i.validFrom, verifiedAt: i.verifiedAt ?? null } : { validFrom: i, verifiedAt: null }))
    .filter((r): r is { validFrom: string; verifiedAt: string | null } => !!r.validFrom)
    .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  if (!rows.length) return "";
  const o = rows[0];
  let note = `이 답은 ${o.validFrom} 기준 정보입니다${o.verifiedAt ? `(공식 문서 확인 ${o.verifiedAt})` : ""}.`;
  if ((o.verifiedAt ?? o.validFrom) < priceChangeDate) note += " 단가·한도는 재확인이 필요합니다.";
  return note;
}
