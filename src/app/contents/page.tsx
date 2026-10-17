import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { pendingByContent, writtenBeforeBaseline } from "@/lib/docs/reconfirm";
import { ARTICLE_TYPE_LABEL, AUDIENCE_LABEL, PLAN_LABEL, type ArticleType, type Audience } from "@/lib/review/meta";
import { contentTier, freshness, FRESH_LABEL, TIER_LABEL } from "@/lib/trust";

export const dynamic = "force-dynamic";


type Row = { id: string; title: string; body_md: string; category: string | null; valid_from: Date | null; source_refs: unknown; published_at: Date | null; sim: number | null };

async function ContentsPageImpl({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const rows: Row[] = q
    ? await db.$queryRaw<Row[]>`
        SELECT id, title, body_md, category, valid_from, source_refs, published_at,
               GREATEST(word_similarity(${q}, title), word_similarity(${q}, left(body_md, 600))) AS sim
        FROM contents WHERE status = 'published' AND type = 'faq'
          AND (
            -- 공백으로 나눈 모든 토큰이 제목+본문 어딘가에 있거나 (AND 매칭)
            (title || ' ' || body_md) ILIKE ALL (SELECT '%' || t || '%' FROM unnest(string_to_array(${q}, ' ')) AS t WHERE t <> '')
            -- 또는 trigram 단어 유사도가 충분히 높거나 (오타·어미 변화 허용)
            OR word_similarity(${q}, title) > 0.25
          )
        ORDER BY sim DESC NULLS LAST, published_at DESC LIMIT 50`
    : (await db.content.findMany({ where: { status: "published", type: "faq" }, orderBy: { publishedAt: "desc" }, take: 100 })).map((c) => ({
        id: c.id, title: c.title, body_md: c.bodyMd, category: c.category, valid_from: c.validFrom, source_refs: c.sourceRefs, published_at: c.publishedAt, sim: null,
      }));

  // 메타·신뢰도 표시에 쓰는 추가 정보 (RV-43·46·54·58)
  const ids = rows.map((r) => r.id);
  const extra = await db.content.findMany({ where: { id: { in: ids } }, select: { id: true, articleType: true, audience: true, appliesTo: true, verifiedAt: true, officialRefs: true, sourceAssetId: true, publishedAt: true, createdAt: true } });
  const kinds = new Map((await db.asset.findMany({ where: { id: { in: extra.map((e) => e.sourceAssetId).filter(Boolean) as string[] } }, select: { id: true, kind: true } })).map((a) => [a.id, a.kind]));
  const pending = await pendingByContent(ids);
  const preBaseline = await writtenBeforeBaseline(extra);
  const meta = new Map(extra.map((e) => [e.id, e]));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">공용 FAQ (Gold)</h1>
        <p className="text-sm text-muted-foreground">사람이 승인한 것만. 모든 항목에 출처(파일·페이지)와 시효가 붙는다. v0 검색은 전문검색 + trigram (R2-11).</p>
      </div>
      <form className="flex gap-2">
        <input name="q" defaultValue={q ?? ""} placeholder="예: 감사 로그 Team" className="w-full max-w-md rounded border bg-background px-3 py-1.5 text-sm" />
        <button className="rounded border px-3 py-1.5 text-sm">검색</button>
      </form>
      <div className="text-sm text-muted-foreground">{rows.length}건</div>
      {rows.map((r) => {
        const refs = (Array.isArray(r.source_refs) ? r.source_refs : []) as { filename: string; pageNo: number }[];
        const m = meta.get(r.id);
        const reconfirmPending = (pending.get(r.id) ?? 0) > 0;
        const tier = m ? contentTier({ officialRefs: m.officialRefs, sourceKind: m.sourceAssetId ? kinds.get(m.sourceAssetId) : null, reconfirmPending }) : null;
        const fr = freshness({ verifiedAt: m?.verifiedAt, validFrom: r.valid_from, category: r.category, reconfirmPending });
        return (
          <Card key={r.id}>
            <CardContent className="space-y-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.title}</span>
                {r.category && <Badge variant="secondary">{r.category}</Badge>}
                {tier && <Badge variant={tier === "A" ? "default" : tier === "B" ? "secondary" : "destructive"}>{TIER_LABEL[tier]}</Badge>}
                {r.valid_from && <Badge variant="outline">기준 {r.valid_from.toISOString().slice(0, 10)}~</Badge>}
                {m?.verifiedAt && <Badge variant="outline">확인 {m.verifiedAt.toISOString().slice(0, 10)}</Badge>}
                <Badge variant={fr.stage === "stale" ? "destructive" : "outline"} title={fr.reviewDueAt ? `검토 기한 ${fr.reviewDueAt.toISOString().slice(0, 10)}` : "기준일 없음"}>{FRESH_LABEL[fr.stage]}</Badge>
                {reconfirmPending && <Badge variant="destructive">재확인 필요 (원문 변경)</Badge>}
                {preBaseline.has(r.id) && <Badge variant="outline" title="이 FAQ를 쓴 뒤에 공식 문서 기준선을 수집했습니다. 기준선과의 일치를 보증하지 않습니다 (RV-40)">기준선 이전 작성</Badge>}
                {m && <Badge variant="outline">{ARTICLE_TYPE_LABEL[m.articleType as ArticleType] ?? m.articleType} · {AUDIENCE_LABEL[m.audience as Audience] ?? m.audience} · {m.appliesTo.length ? m.appliesTo.map((p) => PLAN_LABEL[p] ?? p).join("·") : "플랜 미지정"}</Badge>}
                {r.sim != null && <span className="text-xs text-muted-foreground">유사도 {(Number(r.sim) * 100).toFixed(0)}%</span>}
              </div>
              <p className="whitespace-pre-wrap text-sm">{r.body_md}</p>
              <div className="text-xs text-muted-foreground">출처: {refs.map((x, i) => <span key={i}>[{i + 1}] {x.filename} p.{x.pageNo} </span>)}</div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default definePage("/contents", ROLES.operator, ContentsPageImpl);
