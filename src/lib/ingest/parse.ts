import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export type ParsedPage = { page_no: number; title: string; text: string };
export type ParsedDoc = { file: string; kind: string; doc_date: string; page_count: number; pages: ParsedPage[] };

export const SUPPORTED = ["pdf", "pptx", "docx", "md", "txt"] as const;

/** R2-18: Python 파서를 자식 프로세스로 호출. Python은 JSON만 낸다. */
export async function parseFile(absPath: string): Promise<ParsedDoc> {
  const py = process.env.PYTHON_BIN ?? "python";
  const script = path.resolve(process.cwd(), "scripts/ingest/parse.py");
  const outDir = path.resolve(process.cwd(), "data/tmp");
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `parse_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
  await run(py, ["-X", "utf8", script, absPath, "--out", out], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  const doc = JSON.parse(fs.readFileSync(out, "utf8")) as ParsedDoc;
  fs.rmSync(out, { force: true });
  return doc;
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
  const outDir = path.resolve(process.cwd(), "data/tmp");
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `qa_${Date.now()}.json`);
  await run(py, ["-X", "utf8", script, absPath, "--out", out], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  const doc = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.rmSync(out, { force: true });
  return doc;
}
