import type { Candidate } from "../ask/retrieve";

/**
 * 답변 엔진 인터페이스 (ADR-013, S1, Q108~Q110).
 * "질문 → 검색 → 생성"만 어댑터가 맡고, 캐시·직반환 판정·인용 검증·시효/등급·저장은 `src/lib/ask/ask.ts`의 공통 파사드에 남는다.
 *  - search: Gold에서 후보를 찾아 content id와 점수만 돌려준다. 본문·등급·시효는 공통 층이 RLS 컨텍스트로 다시 읽는다(수화) — 엔진이 남의 테넌트 id를 줘도 걸러진다.
 *  - generate: 수화된 후보(본문 포함)를 재료로 문장을 만든다. 인용은 content id. 공통 검증기가 수화 집합 밖 id를 섞은 문장을 버린다.
 *  - sync/purge: 외부 엔진(storm)이 Gold 사본을 들고 있을 때 변경분 반영·테넌트 삭제. own은 할 일이 없다.
 * 폴백 없음: 어댑터가 실패하면 다른 어댑터로 넘어가지 않는다(Q112).
 */
export const ENGINE_NAMES = ["own", "storm", "fake"] as const;
export type EngineName = (typeof ENGINE_NAMES)[number];

/** extraTokens: 테넌트 용어 사전에서 나온 추가 검색 토큰(Q140). contextBlock: 생성 프롬프트 앞에 넣는 "사내 컨텍스트"(Q139). 둘 다 공통 층이 채운다. */
export type EngineContext = { tenantId: string | null; plan: string | null; limit: number; extraTokens?: string[]; contextBlock?: string };

/** 검색 결과 한 건. signals는 own의 점수 구성(디버그 표시용), 다른 엔진은 비워도 된다. */
/** kind: gold = contents(FAQ), official = official_doc_chunks(ADR-014 ③). 비우면 gold. contentId는 kind별 테이블의 id. */
export type HitKind = "gold" | "official";
export type Hit = { contentId: string; score: number; kind?: HitKind; signals?: { simTitle?: number; tokenRatio?: number; recency?: number } };

export type GeneratedSentence = { text: string; cites: string[] };
export type Generated = {
  unanswerable: boolean;
  /** unanswerable=true이거나 문장이 없을 때의 사유(결과 reason에 그대로 남는다) */
  reason?: string;
  sentences: GeneratedSentence[];
  tokensIn: number;
  tokensOut: number;
  usd: number;
};

export type SyncChange = { contentId: string; op: "publish" | "retire" | "supersede" };

export interface AnswerEngine {
  readonly name: EngineName;
  /** 생성 경로를 쓸 수 있는가. 아니면 사유(reason)로 "확인 필요"가 된다(own: AI 제공자 설정 없음 = no_api_key). */
  ready(): { ok: boolean; reason?: string };
  search(question: string, ctx: EngineContext): Promise<Hit[]>;
  generate(question: string, candidates: Candidate[], ctx: EngineContext): Promise<Generated>;
  sync(changes: SyncChange[], tenantId: string): Promise<void>;
  purge(tenantId: string): Promise<{ deleted: number }>;
}

/** 설정된 엔진을 쓸 수 없다(어댑터 없음·운영에서 금지·알 수 없는 값). 다른 엔진으로 넘어가지 않고 캐시·"확인 필요"만 동작한다. */
export class EngineUnavailableError extends Error {
  constructor(
    public engine: string,
    message: string,
  ) {
    super(message);
    this.name = "EngineUnavailableError";
  }
}
