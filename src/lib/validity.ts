/** R2-16: 단가·한도·모델명이 보이면 needs_validity_tag. 숫자 자체는 마스킹하지 않는다. */
const PATTERNS: { label: string; re: RegExp }[] = [
  { label: "단가(USD)", re: /\$\s?\d+(?:[.,]\d+)?(?:\s?\/\s?(?:1M|M|백만)?\s?(?:토큰|tokens?))?/gi },
  { label: "단가(원)", re: /\d{1,3}(?:,\d{3})+\s?원/g },
  { label: "단가(엔)", re: /[¥￥]\s?\d{1,3}(?:,\d{3})+|\d{1,3}(?:,\d{3})+\s?엔/g },
  { label: "모델명", re: /\b(?:Claude\s+)?(?:Opus|Sonnet|Haiku|Fable|Mythos)\s?\d(?:\.\d)?\b/g },
  { label: "한도·보존", re: /\d+\s?(?:일|개월|년)\s?(?:보존|보관|한도|제한)|(?:한도|상한)\s?\$?\d+/g },
  { label: "종수", re: /\d+\s?종/g },
  { label: "컨텍스트 창", re: /\d{2,4}\s?[kK]\s?(?:토큰|tokens?|컨텍스트)/g },
];

export function findValidityHints(text: string): string[] {
  const out = new Set<string>();
  for (const { label, re } of PATTERNS) {
    for (const m of text.matchAll(re)) out.add(`${label}: ${m[0].trim()}`);
  }
  return [...out].slice(0, 12);
}

/** 파일명의 _YYYY.MM.DD / YYYY-MM-DD → ISO 날짜. 없으면 null. */
export function dateFromFilename(name: string): string | null {
  const m = name.match(/(20\d{2})[._-](\d{1,2})[._-](\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [m[1], m[2].padStart(2, "0"), m[3].padStart(2, "0")];
  return `${y}-${mo}-${d}`;
}
