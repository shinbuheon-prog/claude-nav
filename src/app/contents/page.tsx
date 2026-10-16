import { prisma } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";


type Row = { id: string; title: string; body_md: string; category: string | null; valid_from: Date | null; source_refs: unknown; published_at: Date | null; sim: number | null };

export default async function ContentsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const rows: Row[] = q
    ? await prisma.$queryRaw<Row[]>`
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
    : (await prisma.content.findMany({ where: { status: "published", type: "faq" }, orderBy: { publishedAt: "desc" }, take: 100 })).map((c) => ({
        id: c.id, title: c.title, body_md: c.bodyMd, category: c.category, valid_from: c.validFrom, source_refs: c.sourceRefs, published_at: c.publishedAt, sim: null,
      }));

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
        return (
          <Card key={r.id}>
            <CardContent className="space-y-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.title}</span>
                {r.category && <Badge variant="secondary">{r.category}</Badge>}
                {r.valid_from && <Badge variant="outline">시효 {r.valid_from.toISOString().slice(0, 10)}~</Badge>}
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
