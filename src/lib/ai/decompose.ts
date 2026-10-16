import { assertBudget, estimateTokens, getClient, MODELS, recordUsage } from "./client";
import { findMaskHints } from "../masking";
import { findValidityHints } from "../validity";
import type { ParsedPage } from "../ingest/parse";

/** R2-10 출력 스키마. 카테고리는 76문항 8장 고정. */
export const CATEGORIES = ["계약구조", "지원", "기능", "보안", "이관", "시트", "과금", "청구"] as const;
export type Category = (typeof CATEGORIES)[number];

export type QaDraft = {
  question: string;
  answer: string;
  source_page: number;
  category: Category;
  needs_validity_tag: boolean;
  mask_hints: { type: string; value: string }[];
  validity_hints: string[];
  confidence: number;
};

const SYSTEM = `당신은 클래스메소드코리아의 Claude Enterprise 도입지원 문서를 FAQ 후보로 분해하는 도구입니다.
규칙:
- 주어진 페이지 텍스트에서만 답을 만든다. 페이지에 없는 사실·수치를 추가하지 않는다.
- 한 페이지당 질문 1~3개. 고객(관리자 또는 임직원)이 실제로 물을 법한 문장으로 쓴다.
- 답은 페이지 원문을 요약하되 수치·조건·예외는 그대로 보존한다. 3~6문장.
- 고객사명·담당자명·이메일·금액이 보이면 answer에 그대로 두고(마스킹은 별도 단계), confidence를 낮춘다.
- category는 반드시 다음 중 하나: 계약구조, 지원, 기능, 보안, 이관, 시트, 과금, 청구.
- 페이지가 표지·목차·출처 목록·용어집처럼 Q&A로 만들 내용이 없으면 빈 배열을 낸다.`;

const TOOL = {
  name: "emit_qa",
  description: "페이지에서 뽑은 FAQ 후보 목록을 제출한다.",
  input_schema: {
    type: "object" as const,
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            question: { type: "string" },
            answer: { type: "string" },
            category: { type: "string", enum: [...CATEGORIES] },
            confidence: { type: "number", minimum: 0, maximum: 1 },
          },
          required: ["question", "answer", "category", "confidence"],
        },
      },
    },
    required: ["items"],
  },
};

export type DecomposeResult = { drafts: QaDraft[]; pagesSent: number; pagesSkipped: number; tokensIn: number; tokensOut: number; usd: number };

/** 페이지 단위로 Haiku급 모델에 보내 Q&A 후보를 만든다 (R1-4, R2-12). */
export async function decomposePages(pages: ParsedPage[], opts: { filename: string; maxInputTokens: number }): Promise<DecomposeResult> {
  const client = getClient();
  const res: DecomposeResult = { drafts: [], pagesSent: 0, pagesSkipped: 0, tokensIn: 0, tokensOut: 0, usd: 0 };
  let budgetTokens = opts.maxInputTokens;

  for (const p of pages) {
    const text = p.text?.trim() ?? "";
    if (text.length < 80 || /공식 문서 출처와 핵심 요약|원문으로|목차/.test(p.title)) {
      res.pagesSkipped++;
      continue;
    }
    const est = estimateTokens(text) + 600;
    if (est > budgetTokens) {
      res.pagesSkipped++;
      continue;
    }
    assertBudget();
    const msg = await client.messages.create({
      model: MODELS.bulk,
      max_tokens: 1500,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: "tool", name: "emit_qa" },
      messages: [
        {
          role: "user",
          content: `파일: ${opts.filename}\n페이지 ${p.page_no}${p.title ? ` — ${p.title}` : ""}\n\n${text}`,
        },
      ],
    });
    const tin = msg.usage.input_tokens, tout = msg.usage.output_tokens;
    res.tokensIn += tin;
    res.tokensOut += tout;
    res.usd += recordUsage(MODELS.bulk, tin, tout);
    budgetTokens -= tin;
    res.pagesSent++;

    const tool = msg.content.find((c) => c.type === "tool_use");
    const items = (tool && tool.type === "tool_use" ? (tool.input as { items?: Partial<QaDraft>[] }).items : []) ?? [];
    for (const it of items) {
      if (!it.question || !it.answer) continue;
      const cat = (CATEGORIES as readonly string[]).includes(it.category ?? "") ? (it.category as Category) : "기능";
      const full = `${it.question}\n${it.answer}`;
      const validity = findValidityHints(full);
      res.drafts.push({
        question: it.question,
        answer: it.answer,
        source_page: p.page_no,
        category: cat,
        needs_validity_tag: validity.length > 0,
        mask_hints: findMaskHints(full),
        validity_hints: validity,
        confidence: typeof it.confidence === "number" ? it.confidence : 0.5,
      });
    }
  }
  return res;
}
