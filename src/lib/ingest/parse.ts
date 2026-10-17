import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export type ParsedPage = { page_no: number; title: string; text: string };
export type ParsedDoc = { file: string; kind: string; doc_date: string; page_count: number; pages: ParsedPage[] };

export const SUPPORTED = ["pdf", "pptx", "docx", "md", "txt"] as const;

/** 파이썬 스크립트 실행용 임시 디렉터리(운영 체제 임시 폴더). 끝나면 지운다 — 앱은 로컬 디스크에 상태를 남기지 않는다(G4). */
async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-nav-"));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** R2-18: Python 파서를 자식 프로세스로 호출. Python은 JSON만 낸다. 입력은 바이트라서 저장소에서 읽은 원본을 그대로 넘긴다. */
export async function parseBytes(filename: string, bytes: Buffer): Promise<ParsedDoc> {
  const py = process.env.PYTHON_BIN ?? "python";
  const script = path.resolve(process.cwd(), "scripts/ingest/parse.py");
  return withTemp(async (dir) => {
    const input = path.join(dir, `input${path.extname(filename).toLowerCase()}`);
    const out = path.join(dir, "out.json");
    fs.writeFileSync(input, bytes);
    await run(py, ["-X", "utf8", script, input, "--out", out], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    const doc = JSON.parse(fs.readFileSync(out, "utf8")) as ParsedDoc;
    return { ...doc, file: filename };
  });
}

export type QaImportItem = {
  q_nums: number[];
  verdict: string;
  chapter: number;
  chapter_name: string;
  category: string;
  question: string;
  answer: string;
  status: "review" | "draft";
  valid_from: string;
  notes: string[];
};

/** R2-15: 76문항 매핑 md → JSON (import_qa_md.py). */
export async function importQaMarkdown(absPath: string): Promise<{ file: string; doc_date: string; items: QaImportItem[] }> {
  const py = process.env.PYTHON_BIN ?? "python";
  const script = path.resolve(process.cwd(), "scripts/ingest/import_qa_md.py");
  return withTemp(async (dir) => {
    const out = path.join(dir, "out.json");
    await run(py, ["-X", "utf8", script, absPath, "--out", out], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    return JSON.parse(fs.readFileSync(out, "utf8"));
  });
}
