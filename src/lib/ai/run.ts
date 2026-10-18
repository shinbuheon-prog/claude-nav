import { log } from "../log";
import { currentContext } from "../tenancy";
import { assertWithinLimits, kstDay, recordUsage } from "./meter";
import { costMicroUsd, loadPrice } from "./pricing";
import { getAiProvider } from "./provider";
import { AiLimitError, AiUnavailableError, type AiPurpose, type StructuredRequest } from "./types";

/**
 * 모든 AI 호출의 단일 진입점 (ADR-003·010). 제공자 선택 → 한도 검사 → 호출 → 계량.
 * 호출한 컨텍스트의 테넌트가 곧 과금 대상이다(운영자 컨텍스트는 테넌트 없음 = 내부 호출).
 * 호출이 예외로 끝나면 토큰을 알 수 없어 기록하지 않는다. 다른 제공자로 넘어가지 않는다(폴백 없음).
 */
export type AiCall = StructuredRequest & { purpose: AiPurpose };
export type AiCallResult = { toolInput: unknown | null; tokensIn: number; tokensOut: number; usd: number; model: string };

export async function callStructured(call: AiCall): Promise<AiCallResult> {
  const provider = getAiProvider();
  if (!provider.available()) throw new AiUnavailableError(`AI 제공자(${provider.name}) 설정이 없습니다.`);
  const tenantId = currentContext().tenantId;
  try {
    await assertWithinLimits(tenantId);
  } catch (e) {
    if (e instanceof AiLimitError) log.warn("ai.limit", { scope: e.scope, purpose: call.purpose });
    throw e;
  }
  const t0 = Date.now();
  const res = await provider.structured(call).catch((e) => {
    log.error("ai.call_failed", { provider: provider.name, purpose: call.purpose, errorName: e instanceof Error ? e.name : "Error", durationMs: Date.now() - t0 });
    throw e;
  });
  const model = provider.modelFor(call.tier);
  const price = await loadPrice(model, kstDay());
  const costMicro = costMicroUsd(res.tokensIn, res.tokensOut, price);
  await recordUsage({ tenantId, model, purpose: call.purpose, source: provider.name, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costMicro, basis: price.basis });
  log.info("ai.call", { provider: provider.name, model, purpose: call.purpose, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costMicroUsd: costMicro, durationMs: Date.now() - t0 });
  return { toolInput: res.toolInput, tokensIn: res.tokensIn, tokensOut: res.tokensOut, usd: costMicro / 1_000_000, model };
}

/** 대략 토큰 추정 (한국어 혼합 텍스트: 1토큰 ≈ 2.5자). 파일당 상한 검사용. */
export function estimateTokens(text: string) {
  return Math.ceil(text.length / 2.5);
}
