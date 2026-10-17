import { db } from "../tenancy";

/**
 * 모델 단가 (ADR-010). 단가는 `model_prices` 표에 변경 이력으로 두고(행 추가만), 호출 당일(KST)에 유효한 최신 행을 쓴다.
 * 표에 없는 모델은 보수적 추정 단가로 계산하고 "추정"으로 표시한다. 금액은 마이크로달러(1e-6 USD) 정수.
 * USD/100만 토큰 단가 × 토큰 수 = 마이크로달러이므로 곱셈 한 번으로 정수에 가깝게 떨어진다.
 */
export type Price = { inUsdPerMtok: number; outUsdPerMtok: number; basis: "measured" | "estimate" };
export const FALLBACK_PRICE: Price = { inUsdPerMtok: 3, outUsdPerMtok: 15, basis: "estimate" };

export function costMicroUsd(tokensIn: number, tokensOut: number, p: Price): number {
  return Math.round(tokensIn * p.inUsdPerMtok + tokensOut * p.outUsdPerMtok);
}

export type PriceRow = { model: string; effectiveFrom: string; inUsdPerMtok: number; outUsdPerMtok: number; basis: "measured" | "estimate" };

/** 순수 함수: 그 모델의 행 중 effectiveFrom ≤ day인 가장 최근 행. 없으면 폴백(추정). */
export function pickPrice(rows: PriceRow[], model: string, day: string): Price {
  const hit = rows.filter((r) => r.model === model && r.effectiveFrom <= day).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  return hit ? { inUsdPerMtok: hit.inUsdPerMtok, outUsdPerMtok: hit.outUsdPerMtok, basis: hit.basis } : FALLBACK_PRICE;
}

export async function loadPrice(model: string, day: string): Promise<Price> {
  const rows = await db.modelPrice.findMany({ where: { model, effectiveFrom: { lte: new Date(`${day}T00:00:00Z`) } }, orderBy: { effectiveFrom: "desc" }, take: 1 });
  return pickPrice(
    rows.map((r) => ({ model: r.model, effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10), inUsdPerMtok: Number(r.inputUsdPerMtok), outUsdPerMtok: Number(r.outputUsdPerMtok), basis: r.basis as "measured" | "estimate" })),
    model,
    day,
  );
}
