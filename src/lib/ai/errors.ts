/** Anthropic API 실패 사유를 운영자가 할 일로 번역한다 (2026-10-16: 키는 유효했으나 크레딧 0으로 400 발생). */
export function humanizeAiError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/credit balance is too low/i.test(raw)) return "Anthropic API 크레딧이 없습니다. Anthropic 콘솔 › Plans & Billing에서 크레딧을 충전한 뒤 다시 시도하세요.";
  if (/invalid x-api-key|authentication_error/i.test(raw)) return "ANTHROPIC_API_KEY가 유효하지 않습니다. .env.local의 값을 확인하세요.";
  if (/rate_limit|overloaded/i.test(raw)) return "API 속도 제한 또는 과부하입니다. 잠시 후 다시 시도하세요.";
  if (/일일 비용 상한|AI 월 상한/.test(raw)) return raw;
  return raw.length > 300 ? raw.slice(0, 300) + "…" : raw;
}
