import { AiUnavailableError, type AiProvider, type AiTier, type StructuredRequest, type StructuredResponse } from "../types";

/**
 * Amazon Bedrock(Converse API) 어댑터 — v1 고객 경로의 기본 (ADR-003).
 * **미검증(DN-4)**: Bedrock 접근 권한이 있는 AWS 계정이 없어 실제 호출을 해 보지 못했다. 요청·응답 변환은 계약 테스트(가짜 클라이언트)로만 확인했다.
 * 모델 ID는 계정·리전의 추론 프로필에 따라 달라 기본값을 두지 않는다(환경 변수로 반드시 지정). 리전은 AWS_REGION 하나만 쓴다.
 */
type ConverseSend = (command: unknown) => Promise<{
  output?: { message?: { content?: { toolUse?: { input?: unknown } }[] } };
  usage?: { inputTokens?: number; outputTokens?: number };
}>;

const modelIds = (): Record<AiTier, string | undefined> => ({ bulk: process.env.BEDROCK_MODEL_BULK, answer: process.env.BEDROCK_MODEL_ANSWER });

export function bedrockProvider(opts: { send?: ConverseSend } = {}): AiProvider {
  return {
    name: "bedrock",
    available: () => !!process.env.AWS_REGION && !!modelIds().bulk && !!modelIds().answer,
    modelFor: (tier) => modelIds()[tier] ?? "",
    async structured(req: StructuredRequest): Promise<StructuredResponse> {
      const modelId = modelIds()[req.tier];
      if (!process.env.AWS_REGION || !modelId) throw new AiUnavailableError("Bedrock 설정이 없습니다: AWS_REGION, BEDROCK_MODEL_BULK, BEDROCK_MODEL_ANSWER");
      const input = {
        modelId,
        system: [{ text: req.system }],
        messages: [{ role: "user", content: [{ text: req.user }] }],
        inferenceConfig: { maxTokens: req.maxTokens },
        toolConfig: {
          tools: [{ toolSpec: { name: req.tool.name, description: req.tool.description, inputSchema: { json: req.tool.inputSchema } } }],
          toolChoice: { tool: { name: req.tool.name } },
        },
      };
      let send = opts.send;
      let command: unknown = { input };
      if (!send) {
        const sdk = await import("@aws-sdk/client-bedrock-runtime");
        const client = new sdk.BedrockRuntimeClient({ region: process.env.AWS_REGION });
        send = (c) => client.send(c as never) as never;
        command = new sdk.ConverseCommand(input as never);
      }
      const res = await send(command);
      const tool = res.output?.message?.content?.find((c) => c.toolUse);
      return { toolInput: tool?.toolUse?.input ?? null, tokensIn: res.usage?.inputTokens ?? 0, tokensOut: res.usage?.outputTokens ?? 0 };
    },
  };
}
