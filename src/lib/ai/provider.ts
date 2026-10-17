import { anthropicProvider } from "./providers/anthropic";
import { bedrockProvider } from "./providers/bedrock";
import { fakeProvider } from "./providers/fake";
import type { AiProvider } from "./types";

/**
 * 제공자 선택 (ADR-003). 환경 변수 AI_PROVIDER = anthropic | bedrock | fake.
 *  - 개발: 비우면 anthropic(키가 있을 때만 동작). fake는 시험용.
 *  - 운영: 반드시 지정. bedrock이 고객 경로 기본이다. anthropic은 내부·평가 배포에서만 AI_ALLOW_DIRECT_ANTHROPIC=1로 허용, fake는 거부.
 *  - 한 호출이 실패해도 다른 제공자로 넘어가지 않는다(폴백 없음): 직반환·"확인 필요"로만 동작.
 */
export function getAiProvider(): AiProvider {
  const prod = process.env.NODE_ENV === "production";
  const name = process.env.AI_PROVIDER?.trim() || (prod ? undefined : "anthropic");
  if (name === "bedrock") return bedrockProvider();
  if (name === "anthropic") {
    if (prod && process.env.AI_ALLOW_DIRECT_ANTHROPIC !== "1") throw new Error("운영의 고객 경로에서는 Anthropic 직접 호출을 쓸 수 없습니다. AI_PROVIDER=bedrock으로 설정하세요 (내부·평가 배포만 AI_ALLOW_DIRECT_ANTHROPIC=1).");
    return anthropicProvider;
  }
  if (name === "fake") {
    if (prod) throw new Error("운영에서는 fake AI 제공자를 쓸 수 없습니다.");
    return fakeProvider;
  }
  throw new Error("AI_PROVIDER가 설정되지 않았거나 알 수 없는 값입니다 (anthropic | bedrock).");
}

/** 화면 표시용: 설정 오류도 예외 대신 값으로 돌려준다. */
export function aiStatus(): { provider: string | null; available: boolean; error: string | null } {
  try {
    const p = getAiProvider();
    return { provider: p.name, available: p.available(), error: null };
  } catch (e) {
    return { provider: null, available: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** AI 기능을 쓸 수 있는가(설정 오류면 false). */
export const aiAvailable = () => aiStatus().available;
