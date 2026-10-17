import Anthropic from "@anthropic-ai/sdk";
import { AiUnavailableError, type AiProvider, type AiTier, type StructuredRequest, type StructuredResponse } from "../types";

/**
 * Anthropic API 직접 호출. 내부 v0와 평가 전용이다(ADR-003): 저장은 미국, 추론 위치는 기본 글로벌.
 * 운영에서는 AI_ALLOW_DIRECT_ANTHROPIC=1을 명시해야 고를 수 있다(provider.ts).
 */
const MODELS: Record<AiTier, string> = {
  bulk: process.env.MODEL_BULK ?? "claude-haiku-5-5",
  answer: process.env.MODEL_ANSWER ?? "claude-sonnet-5-5",
};

export const anthropicProvider: AiProvider = {
  name: "anthropic",
  available: () => !!process.env.ANTHROPIC_API_KEY,
  modelFor: (tier) => MODELS[tier],
  async structured(req: StructuredRequest): Promise<StructuredResponse> {
    if (!process.env.ANTHROPIC_API_KEY) throw new AiUnavailableError("ANTHROPIC_API_KEY가 .env.local에 없습니다. 사용자가 직접 입력해야 합니다 (R1-2).");
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const msg = await client.messages.create({
      model: MODELS[req.tier],
      max_tokens: req.maxTokens,
      system: req.system,
      tools: [{ name: req.tool.name, description: req.tool.description, input_schema: req.tool.inputSchema as { type: "object" } }],
      tool_choice: { type: "tool", name: req.tool.name },
      messages: [{ role: "user", content: req.user }],
    });
    const tool = msg.content.find((c) => c.type === "tool_use");
    return { toolInput: tool && tool.type === "tool_use" ? tool.input : null, tokensIn: msg.usage.input_tokens, tokensOut: msg.usage.output_tokens };
  },
};
