import { createHash } from "node:crypto";

/** F1-30: 캐시 키 정규화. NFKC → 소문자 → 공백·문장부호 제거 → 끝 조사·어미 제거 → sha256. 어순은 보존. */
const TAIL_PARTICLES = ["습니까", "인가요", "일까요", "나요", "까요", "가요", "죠", "요", "은", "는", "이", "가", "을", "를", "도", "에", "의", "로"];

export function normalizeQuestion(q: string): string {
  let s = q.normalize("NFKC").toLowerCase();
  s = s.replace(/[\s\p{P}\p{S}]+/gu, "");
  let changed = true;
  while (changed && s.length > 2) {
    changed = false;
    for (const p of TAIL_PARTICLES) {
      if (s.endsWith(p) && s.length - p.length >= 2) {
        s = s.slice(0, -p.length);
        changed = true;
        break;
      }
    }
  }
  return s;
}

export function cacheKey(q: string): string {
  return createHash("sha256").update(normalizeQuestion(q)).digest("hex");
}

/** 검색용 토큰: 공백 기준, 2자 이상, 중복 제거. */
export function tokenize(q: string): string[] {
  return [...new Set(q.normalize("NFKC").split(/[\s\p{P}]+/u).map((t) => t.trim()).filter((t) => t.length >= 2))].slice(0, 12);
}
