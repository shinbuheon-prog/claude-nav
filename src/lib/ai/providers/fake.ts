import type { AiProvider, StructuredRequest, StructuredResponse } from "../types";

/**
 * 시험·시연용 가짜 제공자. 운영에서는 고를 수 없다(provider.ts). 응답은 `setFakeResponder`로 정한다.
 * 계약 테스트의 기준 구현이기도 하다: 실제 어댑터도 같은 계약(도구 입력 반환, 토큰 수 반환)을 지켜야 한다.
 */
type Responder = (req: StructuredRequest) => StructuredResponse | Promise<StructuredResponse>;
let responder: Responder = () => ({ toolInput: null, tokensIn: 0, tokensOut: 0 });

export function setFakeResponder(r: Responder | null) {
  if (!process.env.VITEST) throw new Error("setFakeResponder는 테스트에서만 쓸 수 있습니다.");
  responder = r ?? (() => ({ toolInput: null, tokensIn: 0, tokensOut: 0 }));
}

export const fakeProvider: AiProvider = {
  name: "fake",
  available: () => true,
  modelFor: (tier) => `fake-${tier}`,
  structured: (req) => Promise.resolve(responder(req)),
};
