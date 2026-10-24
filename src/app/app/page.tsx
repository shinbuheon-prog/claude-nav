import { tenantAiMonth } from "@/lib/ai/meter";
import { definePage, ROLES } from "@/lib/auth/guard";
import { fmtUsd, translator } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";
import { PLAN_LABEL } from "@/lib/review/meta";
import { currentContext, db } from "@/lib/tenancy";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AskScreen } from "./ui";

export const dynamic = "force-dynamic";

/**
 * 임직원 홈 = 문의창구 (S3-1). 확정 FAQ(공용 + 사내)만 검색해 근거와 함께 답한다. 질문자 플랜은 테넌트 설정에서 자동으로 쓴다.
 * 운영자가 열면 테넌트가 없으므로 공용 FAQ만 보이고 상한 표시는 생략한다(미리보기).
 */
async function AppHomeImpl() {
  const locale = await getLocale();
  const t = translator(locale);
  const ctx = currentContext();
  const [faqCount, pendingCount, quick, tenant, ai] = await Promise.all([
    db.content.count({ where: { status: "published", type: "faq" } }),
    db.inquiry.count({ where: { status: "needs_review", ...(ctx.tenantId ? { tenantId: ctx.tenantId } : {}) } }),
    db.content.findMany({ where: { status: "published", type: "faq" }, orderBy: { publishedAt: "desc" }, take: 3, select: { title: true } }),
    ctx.tenantId ? db.tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true, claudePlan: true } }) : null,
    ctx.tenantId ? tenantAiMonth(ctx.tenantId) : null,
  ]);
  const plan = tenant?.claudePlan ?? null;
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("home.kicker")}{tenant ? ` · ${tenant.name}` : ""}</p>
        <h1 className="text-2xl font-semibold">{t("home.headline")}</h1>
        <p className="text-sm text-muted-foreground">{t("app.tagline")}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Stat label={t("stat.faq")} value={`${faqCount}`} unit={t("stat.faq.unit")} />
        <Stat label={t("stat.pending")} value={`${pendingCount}`} unit={t("stat.pending.unit")} />
        <Stat label={t("stat.ai")} value={ai ? `${ai.calls}` : "—"} unit={ai ? `${t("stat.ai.unit")} · ${t("stat.ai.limit", { limit: fmtUsd(ai.limitMicro / 1_000_000, locale) })}` : t("stat.ai.internal")} />
      </div>
      <AskScreen locale={locale} quick={quick.map((q) => q.title)} plan={plan} planLabel={plan ? (PLAN_LABEL[plan] ?? plan) : null} />
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </CardContent>
    </Card>
  );
}

export default definePage("/app", ROLES.any, AppHomeImpl);
