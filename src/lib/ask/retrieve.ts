import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { tokenize } from "./normalize";

export type Candidate = {
  contentId: string;
  title: string;
  bodyMd: string;
  category: string | null;
  validFrom: string | null;
  sourceRefs: { assetId: string; pageNo: number; filename: string }[];
  officialRefs: string[];
  simTitle: number;
  tokenRatio: number;
  recency: number;
  score: number;
};

const W = {
  title: num("ASK_W_TITLE", 0.5),
  tokens: num("ASK_W_TOKENS", 0.3),
  recency: num("ASK_W_RECENCY", 0.2),
};
function num(k: string, d: number) {
  const v = Number(process.env[k]);
  return Number.isFinite(v) ? v : d;
}

type Row = {
  id: string; title: string; body_md: string; category: string | null; valid_from: Date | null;
  source_refs: unknown; official_refs: string[]; sim_title: number; hit: number;
};

/** F1-21 ①: 전문검색 + trigram으로 후보 20건. F1-31: 가중합 점수로 정렬. 순수 SQL + 순수 함수라 테스트하기 쉽다. */
export async function retrieve(question: string, limit = 20): Promise<Candidate[]> {
  const tokens = tokenize(question);
  const tokenArr = tokens.length ? tokens : [question.trim()];
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    WITH q AS (SELECT ${question}::text AS text, ${tokenArr}::text[] AS toks)
    SELECT c.id, c.title, c.body_md, c.category, c.valid_from, c.source_refs, c.official_refs,
           word_similarity(q.text, c.title) AS sim_title,
           (SELECT count(*) FROM unnest(q.toks) t WHERE (c.title || ' ' || c.body_md) ILIKE '%' || t || '%')::float AS hit
    FROM contents c, q
    WHERE c.status = 'published' AND c.type = 'faq'
    ORDER BY GREATEST(word_similarity(q.text, c.title), word_similarity(q.text, left(c.body_md, 600))) DESC
    LIMIT ${limit * 2}`);
  const scored = rows.map((r) => scoreRow(r, tokenArr.length));
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** 순수 함수: 점수 계산 (단위 테스트 대상). */
export function scoreRow(r: Row, tokenCount: number, now = new Date()): Candidate {
  const tokenRatio = tokenCount ? Math.min(1, Number(r.hit) / tokenCount) : 0;
  const recency = recencyScore(r.valid_from, now);
  const simTitle = Number(r.sim_title) || 0;
  return {
    contentId: r.id,
    title: r.title,
    bodyMd: r.body_md,
    category: r.category,
    validFrom: r.valid_from ? r.valid_from.toISOString().slice(0, 10) : null,
    sourceRefs: (Array.isArray(r.source_refs) ? r.source_refs : []) as Candidate["sourceRefs"],
    officialRefs: r.official_refs ?? [],
    simTitle,
    tokenRatio,
    recency,
    score: W.title * simTitle + W.tokens * tokenRatio + W.recency * recency,
  };
}

/** 시효 최신성: 2년 이상 지났으면 0, 오늘이면 1 (선형). */
export function recencyScore(validFrom: Date | null, now = new Date()): number {
  if (!validFrom) return 0.5;
  const days = (now.getTime() - validFrom.getTime()) / 86_400_000;
  return Math.max(0, Math.min(1, 1 - days / 730));
}
