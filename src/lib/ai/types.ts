/**
 * AI 제공자 인터페이스 (ADR-003). 기능 코드(분해·답변)는 프롬프트와 출력 스키마만 알고, 어느 제공자·어느 모델 ID로 나가는지는 모른다.
 * 호출은 모두 `callStructured`(run.ts)를 거쳐 한도 검사와 계량을 받는다. 고객 경로에는 제공자 폴백이 없다.
 */
export type AiTier = "bulk" | "answer";
export type AiPurpose = "decompose" | "answer";
export type AiSource = "anthropic" | "bedrock" | "fake";

export type ToolDef = { name: string; description: string; inputSchema: Record<string, unknown> };

export type StructuredRequest = {
  tier: AiTier;
  system: string;
  user: string;
  tool: ToolDef; // 모델이 이 도구 호출 형태로만 답한다 (출력 스키마 강제)
  maxTokens: number;
};

export type StructuredResponse = { toolInput: unknown | null; tokensIn: number; tokensOut: number };

export interface AiProvider {
  readonly name: AiSource;
  /** 키·설정이 갖춰져 호출할 수 있는가. false면 AI 기능만 꺼지고 나머지는 동작한다. */
  available(): boolean;
  /** 단가표 조회·계량에 쓰는 이 제공자의 실제 모델 ID */
  modelFor(tier: AiTier): string;
  structured(req: StructuredRequest): Promise<StructuredResponse>;
}

/** 한도 도달. 호출하지 않고 FAQ 직반환·"확인 필요"로만 동작하게 한다 (ADR-010). */
export class AiLimitError extends Error {
  constructor(
    public scope: "global_day" | "tenant_month",
    message: string,
  ) {
    super(message);
    this.name = "AiLimitError";
  }
}

/** 제공자 설정이 없다(키 없음 등). 재시도해도 소용없다. */
export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}
