import { createHash } from "node:crypto";

/**
 * 공식 문서 변경 감시의 순수 함수 모음 (RV-38~41, 57). DB·네트워크를 쓰지 않아 단위 테스트가 쉽다.
 */

/** RV-57: 줄바꿈 통일과 줄 끝 공백 제거만 한다. 그 밖의 가공은 하지 않는다. */
export function normalizeBody(s: string): string {
  return s
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n+$/, "");
}

export function hashBody(normalized: string): string {
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export type DiffOp = { op: "+" | "-" | " "; line: string };

/** 줄 단위 최장 공통 부분열(LCS) 비교. 문서 길이가 커서 표가 너무 크면 집합 비교로 대신한다. */
export function lineOps(oldText: string, newText: string): DiffOp[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  const n = a.length;
  const m = b.length;
  if (n * m > 16_000_000) {
    const bs = new Set(b);
    const as = new Set(a);
    return [...a.filter((l) => !bs.has(l)).map((line) => ({ op: "-" as const, line })), ...b.filter((l) => !as.has(l)).map((line) => ({ op: "+" as const, line }))];
  }
  // dp[i][j] = a[i..], b[j..]의 LCS 길이
  const w = m + 1;
  const dp = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ op: " ", line: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      ops.push({ op: "-", line: a[i++] });
    } else {
      ops.push({ op: "+", line: b[j++] });
    }
  }
  while (i < n) ops.push({ op: "-", line: a[i++] });
  while (j < m) ops.push({ op: "+", line: b[j++] });
  return ops;
}

/** 숫자 토큰: 1,000 / 3.5 / 40% / $15 처럼 단가·한도·기간을 이루는 값. 날짜 안의 숫자도 잡힌다. */
export function numbersIn(line: string): string[] {
  return line.match(/\$?\d[\d,]*(?:\.\d+)?%?/g) ?? [];
}

/** 추가·삭제된 줄에서 숫자 토큰의 다중집합 차이를 구한다. 같은 숫자가 양쪽에 있으면 서로 상쇄한다. */
export function numberChanges(added: string[], removed: string[]): { added: string[]; removed: string[] } {
  const count = (lines: string[]) => {
    const m = new Map<string, number>();
    for (const l of lines) for (const t of numbersIn(l)) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  };
  const a = count(added);
  const r = count(removed);
  const out = { added: [] as string[], removed: [] as string[] };
  for (const [t, n] of a) for (let k = 0; k < n - (r.get(t) ?? 0); k++) out.added.push(t);
  for (const [t, n] of r) for (let k = 0; k < n - (a.get(t) ?? 0); k++) out.removed.push(t);
  return out;
}

export type DiffSummary = {
  addedLines: number;
  removedLines: number;
  numberChanges: { added: string[]; removed: string[] };
  /** 변경 줄과 앞뒤 1줄 문맥. 건너뛴 구간은 "@@"로 표시한다. 길면 잘린다. */
  diffText: string;
  truncated: boolean;
};

export function summarizeDiff(oldText: string, newText: string, maxChars = 20_000): DiffSummary {
  const ops = lineOps(oldText, newText);
  const added = ops.filter((o) => o.op === "+").map((o) => o.line);
  const removed = ops.filter((o) => o.op === "-").map((o) => o.line);
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((o, i) => {
    if (o.op === " ") return;
    for (let k = Math.max(0, i - 1); k <= Math.min(ops.length - 1, i + 1); k++) keep[k] = true;
  });
  const out: string[] = [];
  let skipped = false;
  ops.forEach((o, i) => {
    if (!keep[i]) {
      skipped = true;
      return;
    }
    if (skipped && out.length) out.push("@@");
    skipped = false;
    out.push(`${o.op} ${o.line}`);
  });
  let diffText = out.join("\n");
  const truncated = diffText.length > maxChars;
  if (truncated) diffText = `${diffText.slice(0, maxChars)}\n… (이후 생략)`;
  return { addedLines: added.length, removedLines: removed.length, numberChanges: numberChanges(added, removed), diffText, truncated };
}

/** 약관 HTML에서 본문 텍스트를 뽑는다 (R-19). 스크립트·스타일을 지우고 블록 태그를 줄바꿈으로 바꾼다. */
export function htmlToText(html: string): string {
  let s = html;
  const main = s.match(/<main[\s\S]*?<\/main>/i) ?? s.match(/<article[\s\S]*?<\/article>/i);
  if (main) s = main[0];
  s = s
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|table|section|article|header|footer|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&rsquo;|&#8217;/g, "’")
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/g, '"');
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** 약관류의 "Effective June 17, 2025" 문구를 찾는다 (RV-57). 없으면 null. */
export function findEffectiveDate(text: string): string | null {
  const m = text.match(/Effective(?:\s+(?:as of|date:?))?\s+([A-Z][a-z]+\.? \d{1,2},? \d{4})/);
  return m ? m[1].trim() : null;
}

export type LlmsLink = { title: string; url: string; section: string };

/**
 * support.claude.com/llms.txt에서 영어 구역의 지정 절(###)만 읽어 링크를 모은다 (RV-39).
 * 절 이름은 시작 문자열로 비교하고, 마크다운 이스케이프(\( \))는 무시한다.
 */
export function parseLlmsSections(text: string, wanted: string[]): LlmsLink[] {
  const out: LlmsLink[] = [];
  let inEnglish = false;
  let section: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2 && !line.startsWith("###")) {
      inEnglish = h2[1].trim() === "English";
      section = null;
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      const name = h3[1].replace(/\\/g, "").trim();
      section = inEnglish ? (wanted.find((w) => name.startsWith(w)) ?? null) : null;
      continue;
    }
    if (!section) continue;
    const link = line.match(/^-\s+\[(.+?)\]\((https?:\/\/[^)\s]+)\)/);
    if (link) out.push({ title: link[1], url: link[2].replace(/\.md$/, ""), section });
  }
  return out;
}

/** 지원 문서 URL에서 글 번호를 뽑는다. 슬러그가 있든 없든 같은 글로 본다. */
export function articleId(url: string): string | null {
  return url.match(/\/articles\/(\d+)/)?.[1] ?? null;
}
