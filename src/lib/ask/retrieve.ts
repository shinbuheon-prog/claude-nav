import { Prisma } from "@prisma/client";
import { db } from "../tenancy";
import { tokenize } from "./normalize";
import { expandQuestion } from "./glossary";
import { planFit } from "../review/meta";
import { contentTier, freshness, freshnessScore, type FreshStage, type Tier } from "../trust";

export type Candidate = {
  /** gold = contents(FAQ) · official = official_doc_chunks (ADR-014 ③). 비우면 gold */
  kind?: "gold" | "official";
  contentId: string;
  title: string;
  bodyMd: string;
  category: string | null;
  validFrom: string | null;
  sourceRefs: { assetId: string; pageNo: number; filename: string }[];
  officialRefs: string[];
  appliesTo: string[];
  verifiedAt: string | null;
  tier: Tier; // RV-46·60
  fresh: FreshStage; // RV-58
  reconfirmPending: boolean;
  simTitle: number;
  tokenRatio: number;
  recency: number;
  score: number;
  /** official 전용: 공식 URL(#앵커), 문서 코드, 헤딩 경로, 발췌(최대 OFFICIAL_EXCERPT_CHARS), 청크를 만든 본문 해시 */
  url?: string;
  docCode?: string | null;
  headingPath?: string;
  excerpt?: string;
  sourceHash?: string;
};

export const EXCERPT_CHARS = Number(process.env.OFFICIAL_EXCERPT_CHARS ?? 300);
export const excerptOf = (text: string, n = EXCERPT_CHARS) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text);

const W = {
  title: num("ASK_W_TITLE", 0.5),
  tokens: num("ASK_W_TOKENS", 0.3),
  recency: num("ASK_W_RECENCY", 0.2),
  /** RV-45: 질문자 플랜과의 적합도. 후보를 빼지 않고 순서에만 더한다. */
  plan: num("ASK_W_PLAN", 0.1),
};
function num(k: string, d: number) {
  const v = Number(process.env[k]);
  return Number.isFinite(v) ? v : d;
}

type Row = {
  id: string; title: string; body_md: string; category: string | null; valid_from: Date | null;
  source_refs: unknown; official_refs: string[]; applies_to: string[] | null; sim_title: number; hit: number;
  verified_at?: Date | null; source_kind?: string | null; reconfirm_pending?: number | null;
};

const tokensFor = (question: string, extra: string[] = []) => { const tokens = tokenize(question); const base = tokens.length ? tokens : [question.trim()]; return [...new Set([...base, ...extra.map((e) => e.trim()).filter((e) => e.length >= 2)])]; };

/** 후보 행 SELECT. 검색(retrieve)과 수화(retrieveByIds)가 같은 열·같은 신호를 쓴다. RLS가 공용(NULL)+자기 테넌트 행만 돌려준다. */
function selectRows(question: string, tokenArr: string[], where: Prisma.Sql, tail: Prisma.Sql) {
  return db.$queryRaw<Row[]>(Prisma.sql`
    WITH q AS (SELECT ${question}::text AS text, ${tokenArr}::text[] AS toks)
    SELECT c.id, c.title, c.body_md, c.category, c.valid_from, c.source_refs, c.official_refs, c.applies_to, c.verified_at, a.kind AS source_kind,
           (SELECT count(*) FROM content_reconfirm r WHERE r.content_id = c.id AND r.status = 'pending')::int AS reconfirm_pending,
           word_similarity(q.text, c.title) AS sim_title,
           (SELECT count(*) FROM unnest(q.toks) t WHERE (c.title || ' ' || c.body_md) ILIKE '%' || t || '%')::float AS hit
    FROM contents c LEFT JOIN assets a ON a.id = c.source_asset_id, q
    WHERE c.status = 'published' AND c.type = 'faq' ${where}
    ${tail}`);
}

/** F1-21 ①: 전문검색 + trigram으로 후보 20건. F1-31: 가중합 점수로 정렬. 순수 SQL + 순수 함수라 테스트하기 쉽다. */
export async function retrieve(question: string, limit = 20, userPlan?: string | null, extraTokens: string[] = []): Promise<Candidate[]> {
  const tokenArr = tokensFor(question, extraTokens);
  const rows = await selectRows(question, tokenArr, Prisma.empty, Prisma.sql`ORDER BY GREATEST(word_similarity(q.text, c.title), word_similarity(q.text, left(c.body_md, 600))) DESC LIMIT ${limit * 2}`);
  const scored = rows.map((r) => scoreRow(r, tokenArr.length, new Date(), userPlan));
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * 수화 (Q109): 엔진이 돌려준 content id를 현재 RLS 컨텍스트로 다시 읽어 본문·등급·시효·플랜·재확인 상태를 채운다.
 * 보이지 않는 id(다른 테넌트·미게시·없는 것)는 조용히 빠진다. 순서는 엔진이 준 순서를 지킨다.
 */
export async function retrieveByIds(question: string, ids: string[], userPlan?: string | null, extraTokens: string[] = []): Promise<Candidate[]> {
  if (!ids.length) return [];
  const tokenArr = tokensFor(question, extraTokens);
  const rows = await selectRows(question, tokenArr, Prisma.sql`AND c.id = ANY(${ids}::uuid[])`, Prisma.empty);
  const byId = new Map(rows.map((r) => [r.id, scoreRow(r, tokenArr.length, new Date(), userPlan)]));
  return ids.map((id) => byId.get(id)).filter((c): c is Candidate => !!c);
}

/** 순수 함수: 점수 계산 (단위 테스트 대상). */
export function scoreRow(r: Row, tokenCount: number, now = new Date(), userPlan?: string | null): Candidate {
  const tokenRatio = tokenCount ? Math.min(1, Number(r.hit) / tokenCount) : 0;
  const reconfirmPending = Number(r.reconfirm_pending ?? 0) > 0;
  // RV-58: 카테고리별 검토 주기 대비 경과 비율을 연속값으로 정렬에 반영한다. 재확인 대기 중이면 항상 오래됨.
  const fr = freshness({ verifiedAt: r.verified_at, validFrom: r.valid_from, category: r.category, reconfirmPending, now });
  const recency = reconfirmPending ? 0 : freshnessScore(fr.ratio);
  const simTitle = Number(r.sim_title) || 0;
  return {
    contentId: r.id,
    title: r.title,
    bodyMd: r.body_md,
    category: r.category,
    validFrom: r.valid_from ? r.valid_from.toISOString().slice(0, 10) : null,
    sourceRefs: (Array.isArray(r.source_refs) ? r.source_refs : []) as Candidate["sourceRefs"],
    officialRefs: r.official_refs ?? [],
    appliesTo: r.applies_to ?? [],
    verifiedAt: r.verified_at ? r.verified_at.toISOString().slice(0, 10) : null,
    // 고객사 관리자가 직접 쓴 사내 FAQ는 당사 검수가 아니라 등급 C(담당자 작성) — 출처 표기(kind)로 구분한다 (S3-2)
    tier: contentTier({ officialRefs: r.official_refs ?? [], sourceKind: (Array.isArray(r.source_refs) && (r.source_refs as { kind?: string }[])[0]?.kind === "tenant_admin") ? "operator" : r.source_kind, reconfirmPending }),
    fresh: fr.stage,
    reconfirmPending,
    simTitle,
    tokenRatio,
    recency,
    score: W.title * simTitle + W.tokens * tokenRatio + W.recency * recency + (userPlan ? W.plan * planFit(userPlan, r.applies_to ?? []) : 0),
  };
}

// ───────── 공식 문서 청크 (ADR-014 ③, Q123·Q128) ─────────

type ChunkRow = {
  id: string; doc_id: string; chunk_idx: number; heading_path: string; anchor: string | null; text: string; source_hash: string;
  code: string | null; doc_title: string; url: string; indexed_at: Date | null; sim_head: number; sim_text: number; rank: number; hit: number;
};

const OW = { head: num("ASK_W_OFF_HEAD", 0.4), tokens: num("ASK_W_OFF_TOKENS", 0.3), rank: num("ASK_W_OFF_RANK", 0.2), text: num("ASK_W_OFF_TEXT", 0.1) };

function selectChunks(question: string, tokenArr: string[], where: Prisma.Sql, tail: Prisma.Sql, tsq = latinOrQuery(question)) {
  return db.$queryRaw<ChunkRow[]>(Prisma.sql`
    WITH q AS (SELECT ${question}::text AS text, ${tokenArr}::text[] AS toks, websearch_to_tsquery('english', ${tsq}) AS tsq)
    SELECT ch.id, ch.doc_id, ch.chunk_idx, ch.heading_path, ch.anchor, ch.text, ch.source_hash, d.code, d.title AS doc_title, d.url, d.indexed_at,
           word_similarity(q.text, ch.heading_path) AS sim_head,
           word_similarity(q.text, left(ch.text, 600)) AS sim_text,
           ts_rank(ch.tsv, q.tsq)::float AS rank,
           (SELECT count(*) FROM unnest(q.toks) t WHERE (ch.heading_path || ' ' || ch.text) ILIKE '%' || t || '%')::float AS hit
    FROM official_doc_chunks ch JOIN official_docs d ON d.id = ch.doc_id, q
    WHERE d.watch = true ${where}
    ${tail}`);
}

/** 순수 함수: 청크 행 → Candidate(kind official, 등급 D). 본문 전체는 bodyMd(생성 재료), 화면에는 excerpt만 (RV-40·Q128). */
export function officialCandidate(r: ChunkRow, tokenCount: number): Candidate {
  const tokenRatio = tokenCount ? Math.min(1, Number(r.hit) / tokenCount) : 0;
  const simTitle = Number(r.sim_head) || 0, simText = Number(r.sim_text) || 0, rank = Math.min(1, Number(r.rank) || 0);
  return {
    kind: "official",
    contentId: r.id,
    title: r.heading_path,
    bodyMd: r.text,
    category: null,
    validFrom: null,
    sourceRefs: [{ assetId: "", pageNo: r.chunk_idx, filename: r.doc_title }],
    officialRefs: r.code ? [r.code] : [],
    appliesTo: [],
    verifiedAt: r.indexed_at ? r.indexed_at.toISOString().slice(0, 10) : null,
    tier: "D",
    fresh: "unknown",
    reconfirmPending: false,
    simTitle,
    tokenRatio,
    recency: 0,
    score: OW.head * simTitle + OW.tokens * tokenRatio + OW.rank * rank + OW.text * simText,
    url: r.anchor ? `${r.url}#${r.anchor}` : r.url,
    docCode: r.code,
    headingPath: r.heading_path,
    excerpt: excerptOf(r.text),
    sourceHash: r.source_hash,
  };
}

/** 한국어 질문 → 영문 검색어 사전(A안)을 더한 검색 입력. 사전에 걸린 것이 없으면 원 질문 그대로. */
/** 전문검색 질의: 라틴 문자 단어만 OR로 묶는다. 한국어 토큰은 영문 tsv에 없어 AND(plainto)면 전부 실패하고, "SCIM으로"처럼 조사가 붙은 약어는 라틴 부분만 쓴다. 없으면 어떤 행에도 맞지 않는 질의. */
export function latinOrQuery(text: string): string {
  const words = [...new Set((text.toLowerCase().match(/[a-z][a-z0-9-]{1,}/g) ?? []).filter((w) => w.length >= 2))];
  return words.length ? words.join(" OR ") : "zzznomatchzzz";
}

function officialQuery(question: string, extraTokens: string[] = []): { text: string; tokenArr: string[] } {
  const x = expandQuestion(question);
  // 토큰: 원 질문 토큰 + 코드 사전 영문 검색어 + 테넌트 용어 사전(Q140) + 조사가 붙은 라틴 약어의 라틴 부분("SCIM으로" → "scim")
  const latinParts = tokensFor(question).flatMap((tk) => tk.match(/[A-Za-z][A-Za-z0-9-]+/g) ?? []).map((w) => w.toLowerCase());
  const text = extraTokens.length ? `${x.text} ${extraTokens.join(" ")}` : x.text;
  return { text, tokenArr: [...new Set([...tokensFor(question), ...x.extraTokens, ...extraTokens, ...latinParts])] };
}

/** 공식 문서 청크 검색(어휘·전문검색 + 한→영 사전, 임베딩은 2단계). 점수 0인 행은 돌려주지 않는다. */
export async function retrieveOfficial(question: string, limit = 8, extraTokens: string[] = []): Promise<Candidate[]> {
  const { text, tokenArr } = officialQuery(question, extraTokens);
  const rows = await selectChunks(text, tokenArr, Prisma.sql`AND (ch.tsv @@ q.tsq OR word_similarity(q.text, ch.heading_path) > 0.2 OR EXISTS (SELECT 1 FROM unnest(q.toks) t WHERE ch.heading_path ILIKE '%' || t || '%'))`, Prisma.sql`LIMIT ${limit * 4}`);
  return rows.map((r) => officialCandidate(r, tokenArr.length)).filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

/** 수화: 엔진이 돌려준 청크 id를 다시 읽는다(분류 C라 모두 읽을 수 있지만, 지워진 id·감시 해제 문서는 빠진다). 엔진이 준 순서를 지킨다. */
export async function retrieveOfficialByIds(question: string, ids: string[], extraTokens: string[] = []): Promise<Candidate[]> {
  if (!ids.length) return [];
  const { text, tokenArr } = officialQuery(question, extraTokens);
  const rows = await selectChunks(text, tokenArr, Prisma.sql`AND ch.id = ANY(${ids}::uuid[])`, Prisma.empty);
  const byId = new Map(rows.map((r) => [r.id, officialCandidate(r, tokenArr.length)]));
  return ids.map((id) => byId.get(id)).filter((c): c is Candidate => !!c);
}
