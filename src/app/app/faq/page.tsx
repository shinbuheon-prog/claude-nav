import { definePage, ROLES } from "@/lib/auth/guard";
import { pendingByContent } from "@/lib/docs/reconfirm";
import { fmtDate, translator } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";
import { db } from "@/lib/tenancy";
import { contentTier } from "@/lib/trust";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

type Row = { id: string; title: string; body_md: string; category: string | null; valid_from: Date | null; tenant_id: string | null; official_refs: string[]; verified_at: Date | null; published_at: Date | null; source_refs: unknown };

/** 확정 FAQ 목록 (S3-1). RLS가 공용(NULL) + 자기 테넌트 행만 보여 준다. 운영자용 배지(기준선·메타)는 빼고 고객이 읽을 것만 보인다. */
async function AppFaqImpl({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const locale = await getLocale();
  const t = translator(locale);
  const rows: Row[] = q
    ? await db.$queryRaw<Row[]>`
        SELECT id, title, body_md, category, valid_from, tenant_id, official_refs, verified_at, published_at, source_refs
        FROM contents WHERE status = 'published' AND type = 'faq'
          AND ((title || ' ' || body_md) ILIKE ALL (SELECT '%' || t || '%' FROM unnest(string_to_array(${q}, ' ')) AS t WHERE t <> '')
               OR word_similarity(${q}, title) > 0.25)
        ORDER BY GREATEST(word_similarity(${q}, title), word_similarity(${q}, left(body_md, 600))) DESC, published_at DESC LIMIT 50`
    : (await db.content.findMany({ where: { status: "published", type: "faq" }, orderBy: { publishedAt: "desc" }, take: 100 })).map((c) => ({
        id: c.id, title: c.title, body_md: c.bodyMd, category: c.category, valid_from: c.validFrom, tenant_id: c.tenantId, official_refs: c.officialRefs, verified_at: c.verifiedAt, published_at: c.publishedAt, source_refs: c.sourceRefs,
      }));
  const pending = await pendingByContent(rows.map((r) => r.id));
  const official = new Map((await db.officialDoc.findMany({ where: { code: { in: [...new Set(rows.flatMap((r) => r.official_refs))] } }, select: { code: true, title: true, url: true } })).map((d) => [d.code!, d]));
  const tierKey = { A: "result.tier.A", B: "result.tier.B", C: "result.tier.C", D: "result.tier.D" } as const;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t("faq.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("faq.subtitle")}</p>
      </div>
      <form className="flex gap-2">
        <input name="q" defaultValue={q ?? ""} placeholder={t("faq.search.placeholder")} className="w-full max-w-md rounded border bg-background px-3 py-1.5 text-sm" />
        <button className="rounded border px-3 py-1.5 text-sm">{t("faq.search")}</button>
      </form>
      <div className="text-sm text-muted-foreground">{t("faq.count", { n: rows.length })}</div>
      {rows.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t("faq.empty")}</p>}
      {rows.map((r) => {
        const reconfirm = (pending.get(r.id) ?? 0) > 0;
        const byAdmin = Array.isArray(r.source_refs) && (r.source_refs as { kind?: string }[])[0]?.kind === "tenant_admin";
        const tier = contentTier({ officialRefs: r.official_refs, sourceKind: byAdmin ? "operator" : null, reconfirmPending: reconfirm });
        return (
          <Card key={r.id}>
            <CardContent className="space-y-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.title}</span>
                <Badge variant="outline">{r.tenant_id ? t("faq.scope.tenant") : t("faq.scope.shared")}</Badge>
                {r.category && <Badge variant="secondary">{r.category}</Badge>}
                <Badge variant={tier === "A" ? "default" : tier === "B" ? "secondary" : "outline"}>{t(tierKey[tier])}</Badge>
                {r.valid_from && <Badge variant="outline">{t("faq.validFrom", { date: fmtDate(r.valid_from) })}</Badge>}
                {r.verified_at && <Badge variant="outline">{t("faq.verified", { date: fmtDate(r.verified_at) })}</Badge>}
                {reconfirm && <Badge variant="destructive">{t("faq.reconfirm")}</Badge>}
              </div>
              <p className="whitespace-pre-wrap text-sm">{r.body_md}</p>
              {r.official_refs.length > 0 && (
                <div className="text-xs text-muted-foreground">
                  {t("faq.sources")}: {r.official_refs.map((code) => { const d = official.get(code); return d ? <a key={code} className="mr-2 underline" href={d.url} target="_blank" rel="noreferrer">{d.title}</a> : <span key={code} className="mr-2">{code}</span>; })}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default definePage("/app/faq", ROLES.any, AppFaqImpl);
