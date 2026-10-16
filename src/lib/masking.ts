import fs from "node:fs";
import path from "node:path";

/** R1-5: 고객사명·담당자명("○○님")·이메일·전화는 자동 마스킹 후보. 금액·시트 수는 건드리지 않는다. */
export type MaskHint = { type: "entity" | "person" | "email" | "phone"; value: string };

let cache: { path: string; mtime: number; names: string[] } | null = null;

export function loadEntities(): string[] {
  const p = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.MASK_ENTITIES_FILE ?? "./data/mask/entities.txt");
  if (!fs.existsSync(p)) return [];
  const mtime = fs.statSync(p).mtimeMs;
  if (cache && cache.path === p && cache.mtime === mtime) return cache.names;
  const names = fs
    .readFileSync(p, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !s.startsWith("#"));
  cache = { path: p, mtime, names };
  return names;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+82[-\s]?|0)(?:2|1[016789]|[3-6][1-5]|70)[-\s]?\d{3,4}[-\s]?\d{4}/g;
const PERSON = /([가-힣]{2,4})\s?(님|부장님|차장님|과장님|팀장님|대표님|이사님|매니저님)/g;

export function findMaskHints(text: string): MaskHint[] {
  const hints: MaskHint[] = [];
  const seen = new Set<string>();
  const push = (h: MaskHint) => {
    const k = h.type + ":" + h.value;
    if (!seen.has(k)) {
      seen.add(k);
      hints.push(h);
    }
  };
  for (const n of loadEntities()) if (text.includes(n)) push({ type: "entity", value: n });
  for (const m of text.matchAll(EMAIL)) push({ type: "email", value: m[0] });
  for (const m of text.matchAll(PHONE)) push({ type: "phone", value: m[0] });
  for (const m of text.matchAll(PERSON)) push({ type: "person", value: m[1] + m[2] });
  return hints;
}

const REPL: Record<MaskHint["type"], string> = {
  entity: "○○사",
  person: "담당자님",
  email: "[이메일]",
  phone: "[전화번호]",
};

/** 후보 전부를 치환한 텍스트. 검수자는 결과를 보고 수정한다. */
export function applyMask(text: string, hints: MaskHint[]): string {
  let out = text;
  for (const h of [...hints].sort((a, b) => b.value.length - a.value.length)) {
    out = out.split(h.value).join(REPL[h.type]);
  }
  return out;
}
