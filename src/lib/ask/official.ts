import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { db } from "../tenancy";

const run = promisify(execFile);

/** F1-20·33: 76문항 근거 인덱스 25건을 official_docs에 제목+URL만 들여온다 (크롤 없음). */
export async function importOfficialIndex(absPath: string) {
  const py = process.env.PYTHON_BIN ?? "python";
  const script = path.resolve(process.cwd(), "scripts/ingest/import_official_index.py");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claude-nav-"));
  let doc: { items: { code: string; title: string; url: string; related_q: number[]; tier: string }[] };
  try {
    const out = path.join(tmp, "out.json");
    await run(py, ["-X", "utf8", script, absPath, "--out", out], { windowsHide: true });
    doc = JSON.parse(fs.readFileSync(out, "utf8"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  let n = 0;
  for (const it of doc.items) {
    await db.officialDoc.upsert({
      where: { url: it.url },
      update: { code: it.code, title: it.title, relatedQ: it.related_q, tier: it.tier },
      create: { code: it.code, title: it.title, url: it.url, relatedQ: it.related_q, tier: it.tier },
    });
    n++;
  }
  return { docs: n };
}

/** 76문항 장(章) → 헤더에 적힌 공식 근거 코드. 역매핑 실패 시 폴백 (F1-33). 출처: 고객QA_76문항_답변매핑_2026.08.21.md 장 제목. */
export const CHAPTER_CODES: Record<number, string[]> = {
  3: ["R-2", "R-5", "R-6", "R-7", "E-1"],
  4: ["R-9", "R-10", "R-11", "P-1", "P-2", "P-3"],
  5: ["R-12", "R-13", "R-14", "R-15", "R-16", "R-18"],
  6: ["R-1", "R-3"],
  7: ["R-3", "R-5", "R-17"],
  8: ["R-3"],
};

/** 76문항 후보의 원래 질문 라벨("[질문 복원 필요] Q5,6 · …")에서 문항 번호를 뽑는다. */
export function parseQNums(label: string): number[] {
  const m = label.match(/Q\s*([\d,\s]+)/);
  return m ? m[1].split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n)) : [];
}

/** 문항 번호 → 코드 (관련 문항 역매핑), 없으면 장 코드 폴백. 순수 함수 (단위 테스트 대상). */
export function codesForQuestion(qNums: number[], chapter: number, index: { code: string; relatedQ: number[] }[]): string[] {
  const hit = index.filter((d) => d.relatedQ.some((q) => qNums.includes(q))).map((d) => d.code);
  if (hit.length) return [...new Set(hit)];
  return CHAPTER_CODES[chapter] ?? [];
}

export async function resolveOfficialRefs(storedQuestion: string, chapter: number, explicit: string[], meta?: unknown): Promise<string[]> {
  if (explicit.length) return [...new Set(explicit)];
  const m = (meta ?? {}) as { qNums?: unknown; auto?: { refs?: { code?: string | null }[] } };
  // ADR-014 ④: 문의창구가 공식 문서 발췌로 만든 자동 후보는 그 문서 코드를 공식 근거 기본값으로 쓴다
  const autoCodes = (m.auto?.refs ?? []).map((r) => r.code).filter((c): c is string => typeof c === "string" && c.length > 0);
  if (autoCodes.length) return [...new Set(autoCodes)];
  const qNums = Array.isArray(m.qNums) && m.qNums.every((n) => Number.isInteger(n)) ? (m.qNums as number[]) : parseQNums(storedQuestion);
  if (!qNums.length) return [];
  const index = await db.officialDoc.findMany({ where: { code: { not: null } }, select: { code: true, relatedQ: true } });
  return codesForQuestion(qNums, chapter, index.map((d) => ({ code: d.code!, relatedQ: d.relatedQ })));
}
