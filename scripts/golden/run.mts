// 골든 세트 비교 하네스 (S1-5, Q116·Q117·Q118). 절차·형식은 docs/golden/README.md.
//   npm run golden [-- --engine own|storm] [--tenant 이름] [--limit N] [--label 이름]
//   npm run golden -- --score <run.json>
//   npm run golden -- --compare <A.json> <B.json>
// 실제 ask() 파이프라인을 전용 테넌트의 임직원 컨텍스트로 통과시킨다. 질문 원문은 결과 파일에만 남고 로그에는 남지 않는다(log.ts 규칙 그대로).
import fs from "node:fs";
import path from "node:path";
import { ask, type AskResult } from "../../src/lib/ask/ask";
import { closeDb, ctxOperator, ctxTenant, db, runAs } from "../../src/lib/tenancy";

const ROOT = path.resolve(import.meta.dirname, "../../docs/golden");
const RUNS = path.join(ROOT, "runs");
const TENANT_PREFIX = "골든 세트";

type Fixture = { title: string; body: string; category: string; validFrom: string };
type Question = { id: string; question: string; plan?: string; category: string; expect: { contentTitles?: string[]; officialRefs?: string[]; unanswerable?: boolean }; note?: string };
type Row = {
  id: string; question: string; plan: string | null; engine: string; stage: AskResult["stage"]; reason: string | null;
  citedTitles: string[]; citationCount: number; expectHit: boolean | null; sourceMissing: boolean; tier: string | null;
  latencyMs: number; tokensIn: number; tokensOut: number; usd: number; notice: string; answerHead: string;
};
type Run = { at: string; engine: string; tenant: string; label: string | null; provider: string | null; rows: Row[]; summary: Summary; verdicts?: { O: number; X: number; hold: number; wrongRate: number | null } };
type Summary = { n: number; stages: Record<string, number>; sourceMissing: number; expectHit: number; expectTotal: number; p50Ms: number; p95Ms: number; usd: number; tokensIn: number; tokensOut: number };

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const readJsonl = <T,>(file: string): T[] => fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as T);
const pct = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const kstDay = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

function summarize(rows: Row[]): Summary {
  const stages: Record<string, number> = {};
  for (const r of rows) stages[r.stage] = (stages[r.stage] ?? 0) + 1;
  const lat = rows.map((r) => r.latencyMs);
  return {
    n: rows.length, stages,
    sourceMissing: rows.filter((r) => r.sourceMissing).length,
    expectHit: rows.filter((r) => r.expectHit === true).length,
    expectTotal: rows.filter((r) => r.expectHit !== null).length,
    p50Ms: pct(lat, 0.5), p95Ms: pct(lat, 0.95),
    usd: Math.round(rows.reduce((a, r) => a + r.usd, 0) * 1e6) / 1e6,
    tokensIn: rows.reduce((a, r) => a + r.tokensIn, 0), tokensOut: rows.reduce((a, r) => a + r.tokensOut, 0),
  };
}

function renderMd(run: Run): string {
  const s = run.summary;
  const lines = [
    `# 골든 세트 실행 — ${run.engine} · ${run.at.slice(0, 16).replace("T", " ")}${run.label ? ` · ${run.label}` : ""}`,
    "",
    `테넌트 \`${run.tenant}\` · AI 제공자 ${run.provider ?? "없음"} · 문항 ${s.n}`,
    "",
    "| 지표 | 값 |", "|---|---|",
    `| 단계 분포 | ${Object.entries(s.stages).map(([k, v]) => `${k} ${v}`).join(" · ")} |`,
    `| 출처 누락(답했는데 인용 없음) | ${s.sourceMissing} |`,
    `| 기대 출처 적중 | ${s.expectHit} / ${s.expectTotal} |`,
    `| 지연 p50 / p95 | ${s.p50Ms} ms / ${s.p95Ms} ms |`,
    `| 토큰 in / out · 비용 | ${s.tokensIn} / ${s.tokensOut} · $${s.usd.toFixed(4)} |`,
    ...(run.verdicts ? [`| 사람 판정 O / X / 보류 · 오답률 | ${run.verdicts.O} / ${run.verdicts.X} / ${run.verdicts.hold} · ${run.verdicts.wrongRate === null ? "판정 없음" : `${(run.verdicts.wrongRate * 100).toFixed(1)}%`} |`] : []),
    "",
    "| # | 질문 | 단계 | 사유 | 인용 제목 | 기대 적중 | 등급 | 지연 ms | 비용 |", "|---|---|---|---|---|---|---|---|---|",
    ...run.rows.map((r) => `| ${r.id} | ${r.question} | ${r.stage} | ${r.reason ?? ""} | ${r.citedTitles.join("<br>") || "-"} | ${r.expectHit === null ? "-" : r.expectHit ? "O" : "X"} | ${r.tier ?? "-"} | ${r.latencyMs} | ${r.usd ? `$${r.usd.toFixed(4)}` : "-"} |`),
    "",
    "출처 누락 = 단계가 확인 필요·오류가 아닌데 인용이 0건. 기대 적중 = questions.jsonl의 contentTitles가 모두 인용에 들어 있음(unanswerable 기대는 단계가 unanswerable이면 적중).",
  ];
  return lines.join("\n") + "\n";
}

async function ensureTenant(name: string): Promise<string> {
  if (!name.startsWith(TENANT_PREFIX)) throw new Error(`골든 하네스는 이름이 "${TENANT_PREFIX}"로 시작하는 테넌트에서만 실행합니다: ${name}`);
  return runAs(ctxOperator(), async () => {
    const t = await db.tenant.findFirst({ where: { name } });
    if (t) return t.id;
    return (await db.tenant.create({ data: { name, planTier: "growth", seatCount: 1, claudePlan: "enterprise" } })).id;
  });
}

/** 픽스처를 테넌트 Gold로 심는다(같은 제목은 갱신). 운영자 컨텍스트라 guard_publish를 통과한다. */
async function seedFixtures(tenantId: string, fixtures: Fixture[]) {
  await runAs(ctxOperator(tenantId), async () => {
    for (const f of fixtures) {
      const existing = await db.content.findFirst({ where: { tenantId, title: f.title, type: "faq" } });
      const data = { bodyMd: f.body, category: f.category, status: "published" as const, scope: "tenant" as const, validFrom: new Date(f.validFrom), verifiedAt: new Date(), publishedAt: new Date(), publishedBy: "golden-harness" };
      if (existing) await db.content.update({ where: { id: existing.id }, data });
      else await db.content.create({ data: { tenantId, type: "faq", title: f.title, tags: [], officialRefs: [], appliesTo: ["enterprise"], audience: "member", sourceRefs: [{ filename: "골든 세트 픽스처", pageNo: 0, kind: "golden" }], ...data } });
    }
  });
}

async function setEngine(tenantId: string, engine: string) {
  // S1-3 뒤: answer.engine entitlement. 열이 아직 없으면(리팩터 전 잠금 실행) own만 허용하고 건너뛴다.
  try {
    const { setTenantEngine } = await import("../../src/lib/answer/registry");
    await runAs(ctxOperator(), () => setTenantEngine(tenantId, engine, "golden-harness"));
  } catch (e) {
    if (engine !== "own") throw e;
  }
}

async function runOnce(): Promise<Run> {
  const engine = arg("engine", "own")!;
  const tenantName = arg("tenant", `${TENANT_PREFIX} (하네스)`)!;
  const label = arg("label") ?? null;
  const limit = Number(arg("limit", "0"));
  const fixtures = readJsonl<Fixture>(path.join(ROOT, "fixtures.jsonl"));
  const questions = readJsonl<Question>(path.join(ROOT, "questions.jsonl")).slice(0, limit > 0 ? limit : undefined);
  const tenantId = await ensureTenant(tenantName);
  await seedFixtures(tenantId, fixtures);
  await setEngine(tenantId, engine);
  const { aiStatus } = await import("../../src/lib/ai/provider");
  const provider = aiStatus();
  const rows: Row[] = [];
  for (const q of questions) {
    const t0 = Date.now();
    const r = await runAs(ctxTenant(tenantId, "member", "golden-harness"), () => ask(q.question, { plan: q.plan ?? null }));
    const latencyMs = Date.now() - t0;
    const citedTitles = r.citations.map((c) => c.title);
    const answered = r.stage !== "unanswerable" && r.stage !== "error";
    let expectHit: boolean | null = null;
    if (q.expect.unanswerable) expectHit = r.stage === "unanswerable";
    else if (q.expect.contentTitles?.length) expectHit = q.expect.contentTitles.every((t) => citedTitles.includes(t));
    rows.push({
      id: q.id, question: q.question, plan: q.plan ?? null, engine: (r as AskResult & { engine?: string }).engine ?? engine, stage: r.stage, reason: r.reason ?? null,
      citedTitles, citationCount: r.citations.length, expectHit, sourceMissing: answered && r.citations.length === 0, tier: r.tier,
      latencyMs, tokensIn: r.tokensIn, tokensOut: r.tokensOut, usd: r.usd, notice: r.notice, answerHead: r.answer.slice(0, 120),
    });
    process.stdout.write(`${q.id} ${r.stage.padEnd(13)} ${String(latencyMs).padStart(5)}ms  ${citedTitles[0] ?? r.reason ?? ""}\n`);
  }
  // 미해결 큐 오염 방지: 이 테넌트의 문의는 지운다
  await runAs(ctxOperator(tenantId), async () => { await db.inquiry.deleteMany({ where: { tenantId } }); });
  return { at: new Date().toISOString(), engine, tenant: tenantName, label, provider: provider.available ? provider.provider : null, rows, summary: summarize(rows) };
}

function writeRun(run: Run): string {
  fs.mkdirSync(RUNS, { recursive: true });
  const base = path.join(RUNS, `${kstDay()}_${run.engine}${run.label ? `_${run.label}` : ""}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify(run, null, 2));
  fs.writeFileSync(`${base}.md`, renderMd(run));
  if (!fs.existsSync(`${base}.verdicts.csv`)) fs.writeFileSync(`${base}.verdicts.csv`, ["id,question,stage,verdict,note", ...run.rows.map((r) => `${r.id},"${r.question.replace(/"/g, '""')}",${r.stage},,`)].join("\n") + "\n");
  return base;
}

function score(file: string) {
  const run = JSON.parse(fs.readFileSync(file, "utf8")) as Run;
  const csv = file.replace(/\.json$/, ".verdicts.csv");
  if (!fs.existsSync(csv)) throw new Error(`판정 파일이 없습니다: ${csv}`);
  const v = { O: 0, X: 0, hold: 0 };
  for (const line of fs.readFileSync(csv, "utf8").split("\n").slice(1)) {
    const m = line.match(/,(O|X|hold),[^,]*$/i);
    if (!m) continue;
    const k = m[1].toUpperCase() === "HOLD" ? "hold" : (m[1].toUpperCase() as "O" | "X");
    v[k]++;
  }
  run.verdicts = { ...v, wrongRate: v.O + v.X > 0 ? v.X / (v.O + v.X) : null };
  fs.writeFileSync(file, JSON.stringify(run, null, 2));
  fs.writeFileSync(file.replace(/\.json$/, ".md"), renderMd(run));
  console.log(`판정 반영: O ${v.O} · X ${v.X} · 보류 ${v.hold} · 오답률 ${run.verdicts.wrongRate === null ? "-" : `${(run.verdicts.wrongRate * 100).toFixed(1)}%`}`);
}

/** Q105 판정 + Q118 동일성: 문항별 stage·인용 제목 집합이 같은가. */
function compare(a: string, b: string) {
  const A = JSON.parse(fs.readFileSync(a, "utf8")) as Run, B = JSON.parse(fs.readFileSync(b, "utf8")) as Run;
  const byId = new Map(A.rows.map((r) => [r.id, r]));
  let same = 0; const diffs: string[] = [];
  for (const r of B.rows) {
    const x = byId.get(r.id);
    if (!x) { diffs.push(`${r.id}: A에 없음`); continue; }
    const eq = x.stage === r.stage && JSON.stringify([...x.citedTitles].sort()) === JSON.stringify([...r.citedTitles].sort());
    if (eq) same++; else diffs.push(`${r.id}: ${x.stage}[${x.citedTitles.join("|")}] → ${r.stage}[${r.citedTitles.join("|")}]`);
  }
  console.log(`A ${A.engine} (${A.at.slice(0, 16)}) vs B ${B.engine} (${B.at.slice(0, 16)})`);
  console.log(`동일성: ${same}/${B.rows.length} 문항의 단계·인용 동일${diffs.length ? "\n  " + diffs.join("\n  ") : ""}`);
  const wrongA = A.verdicts?.wrongRate ?? null, wrongB = B.verdicts?.wrongRate ?? null;
  const pass = B.summary.sourceMissing === 0 && (wrongA !== null && wrongB !== null ? wrongB <= wrongA : null);
  console.log(`Q105: 출처 누락 B=${B.summary.sourceMissing} (0 필요) · 오답률 A=${wrongA ?? "판정 없음"} B=${wrongB ?? "판정 없음"} → ${pass === null ? "판정 입력 필요(--score)" : pass ? "통과" : "불통과"}`);
  console.log(`지연 p50/p95: A ${A.summary.p50Ms}/${A.summary.p95Ms} ms · B ${B.summary.p50Ms}/${B.summary.p95Ms} ms · 비용 A $${A.summary.usd} · B $${B.summary.usd}`);
}

if (process.env.NODE_ENV === "production") { console.error("운영 빌드에서는 골든 하네스를 실행하지 않습니다."); process.exit(1); }
try {
  if (arg("score")) score(arg("score")!);
  else if (process.argv.includes("--compare")) { const i = process.argv.indexOf("--compare"); compare(process.argv[i + 1], process.argv[i + 2]); }
  else { const run = await runOnce(); const base = writeRun(run); console.log(`\n요약: ${JSON.stringify(run.summary)}\n저장: ${base}.json / .md / .verdicts.csv`); }
} finally {
  await closeDb();
}
