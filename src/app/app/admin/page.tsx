import { loadUsage, type UsageView } from "@/lib/analytics/dashboard";
import { definePage, ROLES } from "@/lib/auth/guard";
import { fmtUsd, translator, type Locale, type T } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";
import { currentContext, db } from "@/lib/tenancy";
import { CATEGORIES } from "@/lib/tenant/faq";
import { kstStamp } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Line, Tile, pct, tok } from "@/components/usage-widgets";
import { AdminInbox, ContextForm, ContextList, TenantFaqForm } from "../ui";
import { listContextRecords } from "@/lib/tenant/context";

export const dynamic = "force-dynamic";

/**
 * 고객사 관리자 화면 (S3-2): 담당자 확인 대기 질문에 답해 사내 FAQ로 게시, 사내 FAQ 직접 작성, 사용량 읽기 전용.
 * 키 등록·수집 실행·그룹 이름은 운영자 콘솔(/usage)에서만 한다. 운영자가 열면 테넌트가 없어 사용량은 생략한다.
 */
async function AppAdminImpl() {
  const locale = await getLocale();
  const t = translator(locale);
  const ctx = currentContext();
  const inbox = await db.inquiry.findMany({ where: { status: "needs_review", ...(ctx.tenantId ? { tenantId: ctx.tenantId } : {}) }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, question: true, createdAt: true } });
  const usage = ctx.tenantId ? await loadUsage(ctx.tenantId) : null;
  const contextRows = ctx.tenantId ? await listContextRecords() : []; // F11: 운영자가 테넌트 없이 열면 빈 목록
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">{t("admin.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("admin.subtitle")}</p>
      </div>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t("admin.inbox.title")} <span className="text-muted-foreground">({inbox.length})</span></h2>
        <AdminInbox locale={locale} items={inbox.map((i) => ({ id: i.id, question: i.question, createdAt: kstStamp(i.createdAt) }))} categories={CATEGORIES} />
      </section>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t("admin.faq.title")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("admin.faq.subtitle")}</p>
        </CardHeader>
        <CardContent><TenantFaqForm locale={locale} categories={CATEGORIES} /></CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("admin.context.title")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("admin.context.subtitle")}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <ContextForm locale={locale} />
          <ContextList locale={locale} rows={contextRows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.bodyMd, synonyms: r.synonyms, english: r.english, createdAt: kstStamp(r.createdAt) }))} />
        </CardContent>
      </Card>
      {usage && <UsageReadOnly locale={locale} t={t} v={usage} />}
    </div>
  );
}

function UsageReadOnly({ locale, t, v }: { locale: Locale; t: T; v: UsageView }) {
  const last = v.monthly.at(-1);
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">{t("admin.usage.title")}</h2>
      {v.isSeed && <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">{t("admin.usage.seed")}</p>}
      {!v.hasData && <p className="py-6 text-center text-sm text-muted-foreground">{t("admin.usage.empty")}</p>}
      {v.hasData && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t("admin.usage.seat")} value={pct(v.seat?.utilization, t("pending"))} sub={v.seat ? `${v.seat.day} · ${v.seat.mau} / ${v.seat.assigned ?? "—"}` : undefined} />
            <Tile label={t("admin.usage.unused")} value={v.seat?.unused == null ? t("pending") : `${v.seat.unused}`} />
            <Tile label={t("admin.usage.active")} value={v.seat ? `${v.seat.dau} / ${v.seat.wau}` : t("pending")} />
            <Tile label={`${t("admin.usage.cost")}${last?.provisional ? ` ${t("admin.usage.provisional")}` : ""}`} value={last ? fmtUsd(last.usd, locale) : t("pending")} />
          </div>
          <Card>
            <CardContent className="py-4"><Line points={v.daily.map((d) => ({ v: d.usd, provisional: d.provisional }))} label={t("admin.usage.cost")} fmt={(n) => fmtUsd(n, locale)} /></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">{t("admin.usage.monthly")}</CardTitle></CardHeader>
            <CardContent>
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground"><tr><th>{t("admin.usage.month")}</th><th>{t("admin.usage.costCol")}</th><th>{t("admin.usage.tokIn")}</th><th>{t("admin.usage.tokOut")}</th><th></th></tr></thead>
                <tbody>
                  {v.monthly.map((m) => (
                    <tr key={m.month} className="border-t"><td className="py-1">{m.month}</td><td className="tabular-nums">{fmtUsd(m.usd, locale)}</td><td className="tabular-nums">{tok(m.inputTokens)}</td><td className="tabular-nums">{tok(m.outputTokens)}</td><td>{m.provisional ? <Badge variant="secondary">{t("admin.usage.provisionalBadge")}</Badge> : <Badge>{t("admin.usage.settledBadge")}</Badge>}</td></tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}

export default definePage("/app/admin", ROLES.admin, AppAdminImpl);
