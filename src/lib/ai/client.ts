import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";

/** R2-12: 모델 ID·상한은 환경 변수. 키가 없으면 AI 기능만 꺼지고 나머지(파싱·검수)는 동작한다. */
export function hasApiKey() {
  return !!process.env.ANTHROPIC_API_KEY;
}

export function getClient() {
  if (!hasApiKey()) throw new Error("ANTHROPIC_API_KEY가 .env.local에 없습니다. 사용자가 직접 입력해야 합니다 (R1-2).");
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
}

export const MODELS = {
  bulk: process.env.MODEL_BULK ?? "claude-haiku-5-5",
  answer: process.env.MODEL_ANSWER ?? "claude-sonnet-5-5",
};

/**
 * 비용 상한 장부 (P4: 문서가 아니라 장치로 막는다).
 * 단가는 USD/1M 토큰. Sonnet 5는 $2/$10 (README_폴더규칙 2026-09 단가, 실측). Haiku는 공식 확인 전이라 추정값 — MODEL_PRICE_*로 덮어쓴다.
 */
const PRICE: Record<string, { in: number; out: number; label: "실측" | "추정" }> = {
  [MODELS.answer]: { in: num("MODEL_PRICE_ANSWER_IN", 2), out: num("MODEL_PRICE_ANSWER_OUT", 10), label: "실측" },
  [MODELS.bulk]: { in: num("MODEL_PRICE_BULK_IN", 1), out: num("MODEL_PRICE_BULK_OUT", 5), label: "추정" },
};
function num(k: string, d: number) {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
}

const LEDGER = path.resolve(process.cwd(), "data/tmp/budget.json");
type Ledger = { date: string; usd: number; calls: number; tokensIn: number; tokensOut: number };

function readLedger(): Ledger {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const l = JSON.parse(fs.readFileSync(LEDGER, "utf8")) as Ledger;
    if (l.date === today) return l;
  } catch {}
  return { date: today, usd: 0, calls: 0, tokensIn: 0, tokensOut: 0 };
}

export function budgetStatus() {
  const l = readLedger();
  return { ...l, limitUsd: num("DAILY_BUDGET_USD", 5), priceLabel: PRICE[MODELS.bulk].label };
}

export function assertBudget() {
  const s = budgetStatus();
  if (s.usd >= s.limitUsd) throw new Error(`일일 비용 상한 $${s.limitUsd}에 도달했습니다 (오늘 $${s.usd.toFixed(3)}). 내일 다시 시도하거나 DAILY_BUDGET_USD를 조정하세요.`);
}

export function recordUsage(model: string, tokensIn: number, tokensOut: number) {
  const p = PRICE[model] ?? { in: 3, out: 15, label: "추정" as const };
  const usd = (tokensIn * p.in + tokensOut * p.out) / 1_000_000;
  const l = readLedger();
  l.usd += usd;
  l.calls += 1;
  l.tokensIn += tokensIn;
  l.tokensOut += tokensOut;
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.writeFileSync(LEDGER, JSON.stringify(l));
  return usd;
}

/** 대략 토큰 추정 (한국어 혼합 텍스트: 1토큰 ≈ 2.5자). 파일당 상한 검사용. */
export function estimateTokens(text: string) {
  return Math.ceil(text.length / 2.5);
}
