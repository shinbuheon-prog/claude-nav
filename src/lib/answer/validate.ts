import type { GeneratedSentence } from "./types";

export type Grounded = { ok: boolean; sentences: GeneratedSentence[]; dropped: number; reason?: string };

/**
 * 공통 인용 검증기 (Q110, 순수 함수). 어느 엔진이 만든 문장이든 같은 규칙을 지난다:
 * 수화된 후보 집합(allowed) 밖의 content id가 하나라도 섞인 문장, 인용이 없는 문장, 빈 문장은 통째로 버린다.
 * 남는 문장이 없으면 실패 → "확인 필요". own의 번호 검증(`validateCitations`)과 같은 뜻이며, 그 뒤에 한 번 더 id 기준으로 확인한다.
 */
export function groundSentences(sentences: GeneratedSentence[] | undefined, allowed: ReadonlySet<string>): Grounded {
  const kept: GeneratedSentence[] = [];
  let dropped = 0;
  for (const s of sentences ?? []) {
    const text = (s.text ?? "").trim();
    const cites = [...new Set((s.cites ?? []).filter((id) => typeof id === "string" && allowed.has(id)))];
    const hadBad = (s.cites ?? []).some((id) => typeof id !== "string" || !allowed.has(id));
    if (!text || cites.length === 0 || hadBad) {
      dropped++;
      continue;
    }
    kept.push({ text, cites });
  }
  if (kept.length === 0) return { ok: false, sentences: [], dropped, reason: "no_cited_sentences" };
  return { ok: true, sentences: kept, dropped };
}

/** 캐시 키 (Q114): 정규화 질문 해시 + 플랜 + 엔진. 엔진을 바꾸면 이전 엔진의 답을 재사용하지 않는다. */
export function buildCacheKey(normalizedKey: string, plan: string | null, engine: string): string {
  return `${normalizedKey}${plan ? `:${plan}` : ""}:${engine}`;
}
