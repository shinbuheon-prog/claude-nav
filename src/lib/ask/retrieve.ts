import { Prisma } from "@prisma/client";
import { db } from "../tenancy";
import { tokenize } from "./normalize";
import { planFit } from "../review/meta";
import { contentTier, freshness, freshnessScore, type FreshStage, type Tier } from "../trust";

export type Candidate = {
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
};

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

const tokensFor = (question: string) => { const tokens = tokenize(question); return tokens.length ? tokens : [question.trim()]; };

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
export async function retrieve(question: string, limit = 20, userPlan?: string | null): Promise<Candidate[]> {
  const tokenArr = tokensFor(question);
  const rows = await selectRows(question, tokenArr, Prisma.empty, Prisma.sql`ORDER BY GREATEST(word_similarity(q.text, c.title), word_similarity(q.text, left(c.body_md, 600))) DESC LIMIT ${limit * 2}`);
  const scored = rows.map((r) => scoreRow(r, tokenArr.length, new Date(), userPlan));
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * 수화 (Q109): 엔진이 돌려준 content id를 현재 RLS 컨텍스트로 다시 읽어 본문·등급·시효·플랜·재확인 상태를 채운다.
 * 보이지 않는 id(다른 테넌트·미게시·없는 것)는 조용히 빠진다. 순서는 엔진이 준 순서를 지킨다.
 */
export async function retrieveByIds(question: string, ids: string[], userPlan?: string | null): Promise<Candidate[]> {
  if (!ids.length) return [];
  const tokenArr = tokensFor(question);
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
