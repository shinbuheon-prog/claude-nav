import { createHash } from "node:crypto";

/**
 * 공식 문서 본문 → 헤딩 기준 섹션 청크 (ADR-014 ②, Q122). 순수 함수(단위 테스트 대상).
 *  - 마크다운 헤딩(#, ##, ###…)마다 섹션을 나누고, heading_path는 "상위 > 하위" 경로.
 *  - 한 섹션이 MAX_CHARS를 넘으면 문단(빈 줄) 경계로 나누고, 문단 하나가 그보다 길면 문장·줄 단위로 자른다. 겹침은 없다.
 *  - 코드 블록(```)은 안에서 자르지 않고, 표(|로 시작하는 줄 묶음)는 한 문단으로 다룬다.
 *  - 헤딩이 전혀 없는 본문(HTML 추출 약관 등)은 문서 제목을 경로로 쓰고 문단 묶음으로 나눈다.
 *  - 너무 짧은 조각(MIN_CHARS 미만)은 앞 조각에 붙인다. 원문은 그대로(요약·가공 없음, RV-40은 노출 단계에서 지킨다).
 */
export const MAX_CHARS = Number(process.env.OFFICIAL_CHUNK_CHARS ?? 1200);
export const MIN_CHARS = 80;

export type Chunk = { idx: number; headingPath: string; anchor: string | null; text: string; textHash: string; chars: number };

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** GitHub·Mintlify식 앵커: 소문자, 공백 → '-', 문자·숫자·하이픈·한글만 남김 */
export function slugify(heading: string): string {
  return heading.toLowerCase().trim().replace(/[`*_~[\]()]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

type Section = { path: string[]; anchor: string | null; lines: string[] };

/** 1단계: 헤딩으로 섹션을 나눈다. 코드 블록 안의 '#'은 헤딩이 아니다. */
export function splitSections(body: string, title: string): Section[] {
  const out: Section[] = [];
  let cur: Section = { path: [title], anchor: null, lines: [] };
  const stack: { level: number; text: string }[] = [];
  let inCode = false;
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^\s*```/.test(line)) inCode = !inCode;
    const m = !inCode ? line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/) : null;
    if (m) {
      if (cur.lines.some((l) => l.trim())) out.push(cur);
      const level = m[1].length, text = m[2].trim();
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, text });
      // 문서 제목과 같은 헤딩(보통 첫 H1)은 경로에 다시 넣지 않는다 — "제목 > 제목 > 절" 중복 방지
      const sameAsTitle = (s: { text: string }) => s.text.trim().toLowerCase() === title.trim().toLowerCase();
      cur = { path: [title, ...stack.filter((s) => !sameAsTitle(s)).map((s) => s.text)], anchor: slugify(text) || null, lines: [] };
      continue;
    }
    cur.lines.push(line);
  }
  if (cur.lines.some((l) => l.trim())) out.push(cur);
  return out;
}

/** 2단계: 문단 단위로 묶되 코드 블록·표는 깨지 않는다. */
export function paragraphs(lines: string[]): string[] {
  const paras: string[] = [];
  let buf: string[] = [];
  let inCode = false;
  const flush = () => { const t = buf.join("\n").trim(); if (t) paras.push(t); buf = []; };
  for (const line of lines) {
    if (/^\s*```/.test(line)) { if (!inCode) flush(); buf.push(line); inCode = !inCode; if (!inCode) flush(); continue; }
    if (inCode) { buf.push(line); continue; }
    if (!line.trim()) { flush(); continue; }
    buf.push(line);
  }
  flush();
  return paras;
}

function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  if (/^\s*```/.test(text)) return [text]; // 코드 블록은 자르지 않는다(길어도 한 조각)
  const parts: string[] = [];
  let cur = "";
  for (const sent of text.split(/(?<=[.!?。]|\n)\s+/)) {
    if (cur && (cur + " " + sent).length > max) { parts.push(cur.trim()); cur = sent; } else cur = cur ? `${cur} ${sent}` : sent;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.flatMap((p) => (p.length <= max ? [p] : p.match(new RegExp(`[\\s\\S]{1,${max}}`, "g")) ?? [p]));
}

/** 3단계: 섹션 → 청크. 문단을 MAX_CHARS 안에서 이어 붙이고, 짧은 꼬리는 앞에 합친다. */
export function chunkDocument(body: string, title: string, max = MAX_CHARS): Chunk[] {
  const chunks: Chunk[] = [];
  for (const sec of splitSections(body, title)) {
    const pieces: string[] = [];
    let cur = "";
    for (const para of paragraphs(sec.lines).flatMap((p) => splitLong(p, max))) {
      if (cur && (cur.length + 2 + para.length) > max) { pieces.push(cur); cur = para; } else cur = cur ? `${cur}\n\n${para}` : para;
    }
    if (cur) pieces.push(cur);
    if (pieces.length > 1 && pieces[pieces.length - 1].length < MIN_CHARS) { const tail = pieces.pop()!; pieces[pieces.length - 1] += `\n\n${tail}`; }
    const path = sec.path.join(" > ");
    for (const text of pieces) {
      if (!text.trim()) continue;
      chunks.push({ idx: chunks.length, headingPath: path, anchor: sec.anchor, text, textHash: hash(`${path}\n${text}`), chars: text.length });
    }
  }
  return chunks;
}
