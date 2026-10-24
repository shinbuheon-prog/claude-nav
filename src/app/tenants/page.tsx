import { definePage, ROLES } from "@/lib/auth/guard";
import { listTenantSettings } from "@/lib/tenant/settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EngineForm, LimitForm } from "./ui";

export const dynamic = "force-dynamic";

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const ENGINE_LABEL: Record<string, string> = { own: "own — 자체 엔진", storm: "storm — STORM (S2 뒤)", fake: "fake — 시험용" };

/** 운영자: 테넌트별 답변 엔진·AI 월 상한 (S1-3, Q113). 설정 변경은 승인 행위라 감사 기록에 남는다. 고객 화면에는 노출하지 않는다. */
async function TenantsPageImpl() {
  const rows = await listTenantSettings();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">테넌트 설정</h1>
        <p className="text-sm text-muted-foreground">
          답변 엔진은 테넌트별로 고른다(ADR-013). 기본은 <b>own</b>(자체 검색·생성). <b>storm</b>은 어댑터가 들어오고(S2) 골든 세트 비교(Q105)·DPA 반영(Q104) 뒤 파일럿 테넌트에서만 켠다 —
          그 전에 storm으로 두면 그 테넌트는 캐시 외에는 &quot;확인 필요&quot;로만 답한다(폴백 없음). AI 월 상한 변경은 운영자 승인 행위다(ADR-010).
        </p>
      </div>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">테넌트가 없습니다. 사용량 화면에서 만들 수 있습니다.</p>}
      {rows.map((t) => (
        <Card key={t.id}>
          <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm">{t.name}</CardTitle>
            <Badge variant="outline">{t.planTier} · {t.seatCount}시트{t.claudePlan ? ` · ${t.claudePlan}` : ""}</Badge>
            <Badge variant={t.status === "active" ? "secondary" : "destructive"}>{t.status}</Badge>
            <Badge variant={t.engine === "own" ? "secondary" : "default"}>엔진 {ENGINE_LABEL[t.engine] ?? `${t.engine} (알 수 없음)`}</Badge>
            <span className="text-xs text-muted-foreground">{t.id.slice(0, 8)}</span>
          </CardHeader>
          <CardContent className="grid gap-3 text-xs md:grid-cols-2">
            <div className="space-y-1">
              <div className="font-medium">답변 엔진 {t.engineExplicit ? "" : "(기본값)"}</div>
              <EngineForm tenantId={t.id} current={t.engine} />
            </div>
            <div className="space-y-1">
              <div className="font-medium">
                AI 월 상한 {usd(t.monthlyLimitMicro)} {t.monthlyLimitExplicit ? "" : "(기본값)"} · 이번 달 {usd(t.monthMicro)} ({t.monthCalls}회)
              </div>
              <LimitForm tenantId={t.id} currentUsd={t.monthlyLimitMicro / 1_000_000} />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export default definePage("/tenants", ROLES.operator, TenantsPageImpl);
