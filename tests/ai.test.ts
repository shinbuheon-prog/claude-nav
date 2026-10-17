import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_PRICE, costMicroUsd, pickPrice, type PriceRow } from "../src/lib/ai/pricing";
import { aiStatus, getAiProvider } from "../src/lib/ai/provider";
import { anthropicProvider } from "../src/lib/ai/providers/anthropic";
import { bedrockProvider } from "../src/lib/ai/providers/bedrock";
import { fakeProvider, setFakeResponder } from "../src/lib/ai/providers/fake";
import { kstDay, kstMonthStart } from "../src/lib/ai/meter";
import { AiUnavailableError, type AiProvider, type StructuredRequest } from "../src/lib/ai/types";

afterEach(() => {
  vi.unstubAllEnvs();
  setFakeResponder(null);
});

const TOOL = { name: "emit", description: "d", inputSchema: { type: "object", properties: { x: { type: "string" } } } };
const REQ: StructuredRequest = { tier: "answer", system: "S", user: "U", tool: TOOL, maxTokens: 100 };

describe("단가와 금액 (ADR-010)", () => {
  it("USD/100만 토큰 단가 × 토큰 = 마이크로달러 정수", () => {
    expect(costMicroUsd(1000, 500, { inUsdPerMtok: 2, outUsdPerMtok: 10, basis: "measured" })).toBe(7000); // $0.007
    expect(costMicroUsd(0, 0, FALLBACK_PRICE)).toBe(0);
    expect(costMicroUsd(1, 1, { inUsdPerMtok: 0.5, outUsdPerMtok: 0.25, basis: "estimate" })).toBe(1); // 0.75 → 반올림
  });
  const rows: PriceRow[] = [
    { model: "m", effectiveFrom: "2026-01-01", inUsdPerMtok: 1, outUsdPerMtok: 5, basis: "estimate" },
    { model: "m", effectiveFrom: "2026-09-16", inUsdPerMtok: 2, outUsdPerMtok: 10, basis: "measured" },
    { model: "other", effectiveFrom: "2026-01-01", inUsdPerMtok: 9, outUsdPerMtok: 9, basis: "measured" },
  ];
  it("호출 당일에 유효한 가장 최근 단가 행을 쓴다 (변경 이력)", () => {
    expect(pickPrice(rows, "m", "2026-03-01")).toMatchObject({ inUsdPerMtok: 1, basis: "estimate" });
    expect(pickPrice(rows, "m", "2026-09-16")).toMatchObject({ inUsdPerMtok: 2, basis: "measured" });
    expect(pickPrice(rows, "m", "2027-01-01")).toMatchObject({ inUsdPerMtok: 2 });
  });
  it("표에 없는 모델이나 시행일 이전은 보수적 추정 단가로 계산하고 '추정'으로 표시한다", () => {
    expect(pickPrice(rows, "unknown", "2026-10-01")).toEqual(FALLBACK_PRICE);
    expect(pickPrice(rows, "m", "2025-12-31")).toEqual(FALLBACK_PRICE);
    expect(FALLBACK_PRICE.basis).toBe("estimate");
  });
  it("한도의 날짜·월 경계는 KST 기준이다", () => {
    expect(kstDay(new Date("2026-10-17T14:59:00Z"))).toBe("2026-10-17"); // 23:59 KST
    expect(kstDay(new Date("2026-10-17T15:00:00Z"))).toBe("2026-10-18"); // 00:00 KST
    expect(kstMonthStart(new Date("2026-10-31T15:00:00Z"))).toBe("2026-11-01");
  });
});

describe("제공자 선택 (ADR-003)", () => {
  it("개발에서는 비우면 anthropic, fake는 고를 수 있다", () => {
    vi.stubEnv("AI_PROVIDER", "");
    expect(getAiProvider().name).toBe("anthropic");
    vi.stubEnv("AI_PROVIDER", "fake");
    expect(getAiProvider().name).toBe("fake");
  });
  it("운영에서는 제공자를 반드시 지정해야 하고, anthropic 직접 호출은 명시 허용 없이는 거부, fake는 거부", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AI_PROVIDER", "");
    expect(() => getAiProvider()).toThrow();
    vi.stubEnv("AI_PROVIDER", "anthropic");
    expect(() => getAiProvider()).toThrow("Anthropic 직접 호출을 쓸 수 없습니다");
    vi.stubEnv("AI_ALLOW_DIRECT_ANTHROPIC", "1");
    expect(getAiProvider().name).toBe("anthropic");
    vi.stubEnv("AI_PROVIDER", "fake");
    expect(() => getAiProvider()).toThrow("fake");
    vi.stubEnv("AI_PROVIDER", "bedrock");
    expect(getAiProvider().name).toBe("bedrock");
  });
  it("모르는 이름은 거부하고, 화면용 상태는 예외 대신 오류 문구를 돌려준다", () => {
    vi.stubEnv("AI_PROVIDER", "magic");
    expect(() => getAiProvider()).toThrow();
    expect(aiStatus()).toMatchObject({ provider: null, available: false, error: expect.any(String) });
  });
  it("키가 없으면 anthropic은 호출 불가이고 호출하면 AiUnavailableError", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(anthropicProvider.available()).toBe(false);
    await expect(anthropicProvider.structured(REQ)).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe("제공자 계약 (모든 어댑터가 지켜야 하는 것)", () => {
  /** 계약: 모델 ID가 있고, 호출은 도구 입력·토큰 수를 돌려준다. 설정이 없으면 AiUnavailableError. */
  async function contract(p: AiProvider) {
    expect(p.modelFor("bulk")).toBeTruthy();
    expect(p.modelFor("answer")).toBeTruthy();
    const r = await p.structured(REQ);
    expect(r.toolInput).toEqual({ x: "ok" });
    expect(r.tokensIn).toBe(11);
    expect(r.tokensOut).toBe(7);
  }
  it("fake 제공자(기준 구현)", async () => {
    setFakeResponder(() => ({ toolInput: { x: "ok" }, tokensIn: 11, tokensOut: 7 }));
    await contract(fakeProvider);
  });
  it("Bedrock 어댑터: Converse 요청 형태와 응답 변환 (가짜 클라이언트 — 실제 AWS 호출은 미검증, DN-4)", async () => {
    vi.stubEnv("AWS_REGION", "xx-test-1");
    vi.stubEnv("BEDROCK_MODEL_BULK", "test-bulk-model");
    vi.stubEnv("BEDROCK_MODEL_ANSWER", "test-answer-model");
    let sent: { input: Record<string, unknown> } | null = null;
    const p = bedrockProvider({
      send: async (c) => {
        sent = c as { input: Record<string, unknown> };
        return { output: { message: { content: [{ toolUse: { input: { x: "ok" } } }] } }, usage: { inputTokens: 11, outputTokens: 7 } };
      },
    });
    await contract(p);
    const input = sent!.input as { modelId: string; system: { text: string }[]; messages: { role: string; content: { text: string }[] }[]; inferenceConfig: { maxTokens: number }; toolConfig: { toolChoice: { tool: { name: string } }; tools: { toolSpec: { name: string; inputSchema: { json: unknown } } }[] } };
    expect(input.modelId).toBe("test-answer-model");
    expect(input.system[0].text).toBe("S");
    expect(input.messages[0]).toEqual({ role: "user", content: [{ text: "U" }] });
    expect(input.inferenceConfig.maxTokens).toBe(100);
    expect(input.toolConfig.toolChoice).toEqual({ tool: { name: "emit" } });
    expect(input.toolConfig.tools[0].toolSpec.inputSchema.json).toEqual(TOOL.inputSchema);
  });
  it("Bedrock 어댑터: 도구 호출이 없는 응답은 toolInput=null, 설정이 없으면 호출 불가", async () => {
    vi.stubEnv("AWS_REGION", "xx-test-1");
    vi.stubEnv("BEDROCK_MODEL_BULK", "b");
    vi.stubEnv("BEDROCK_MODEL_ANSWER", "a");
    const p = bedrockProvider({ send: async () => ({ output: { message: { content: [{}] } } }) });
    expect(await p.structured(REQ)).toEqual({ toolInput: null, tokensIn: 0, tokensOut: 0 });
    vi.stubEnv("BEDROCK_MODEL_ANSWER", "");
    expect(bedrockProvider().available()).toBe(false);
    await expect(bedrockProvider().structured(REQ)).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe("구조 규칙", () => {
  const root = path.resolve(__dirname, "..");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const sources = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
  const rel = (f: string) => path.relative(root, f).split(path.sep).join("/");
  it("Anthropic SDK와 API 키는 어댑터(providers/anthropic.ts) 밖에서 쓰지 않는다 — 모든 호출은 callStructured를 거친다", () => {
    for (const f of sources) {
      if (rel(f) === "src/lib/ai/providers/anthropic.ts" || rel(f) === "src/lib/ai/errors.ts") continue; // errors.ts는 운영자에게 보일 안내 문구만 담는다
      const s = fs.readFileSync(f, "utf8");
      expect(s, `${rel(f)}: SDK 직접 사용`).not.toMatch(/@anthropic-ai\/sdk/);
      expect(s, `${rel(f)}: 키 직접 참조`).not.toMatch(/ANTHROPIC_API_KEY/);
    }
  });
  it("전역 파일 장부는 없다 (DB 계량으로 대체)", () => {
    for (const f of sources) expect(fs.readFileSync(f, "utf8"), rel(f)).not.toMatch(/budget\.json/);
  });
  it("답변 경로는 한도 도달을 오류가 아니라 '확인 필요'로 처리한다", () => {
    expect(fs.readFileSync(path.join(root, "src/lib/ask/ask.ts"), "utf8")).toMatch(/instanceof AiLimitError\) return await unanswerable/);
  });
  it("모델 ID는 코드에 박지 않는다 — 어댑터의 환경 변수 기본값 외에는 모델 이름 문자열이 없다", () => {
    for (const f of sources) {
      if (rel(f) === "src/lib/ai/providers/anthropic.ts" || rel(f).startsWith("src/lib/analytics/")) continue; // 분석 모의 응답은 별개
      expect(fs.readFileSync(f, "utf8"), rel(f)).not.toMatch(/["'`]claude-(haiku|sonnet|opus)-/);
    }
  });
});
