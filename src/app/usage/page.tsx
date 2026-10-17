import Link from "next/link";
import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { JobsPanel } from "@/components/jobs-panel";
import { recentJobs } from "@/lib/jobs/view";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtUsd, shares } from "@/lib/analytics/calc";
import { loadUsage } from "@/lib/analytics/dashboard";
import { kstStamp } from "@/lib/utils";
import { CreateTenantForm, GroupNames, KeyPanel } from "./ui";

// DB를 읽는 운영자 콘솔: 요청마다 렌더링한다
export const dynamic = "force-dynamic";

const pct = (v: number | null | undefined) => (v == null ? "집계 대기" : `${Math.round(v * 100)}%`);
const tok = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : String(n));

function Bar({ value }: { value: number | null }) {
  return <div className="h-2 w-full overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.round((value ?? 0) * 100)}%` }} /></div>;
}
function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent>
        <div className={`text-2xl font-semibold tabular-nums ${warn ? "text-destructive" : ""}`}>{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}
function Line({ points, label, fmt }: { points: { v: number; provisional: boolean }[]; label: string; fmt: (n: number) => string }) {
  if (points.length < 2) return <p className="text-xs text-muted-foreground">집계 대기 — 2일치 이상 쌓이면 그려집니다.</p>;
  const w = 360, h = 64, max = Math.max(...points.map((p) => p.v), 1);
  const x = (i: number) => (i / (points.length - 1)) * (w - 8) + 4;
  const y = (v: number) => h - 6 - (v / max) * (h - 12);
  const firstProv = points.findIndex((p) => p.provisional);
  const solid = firstProv < 0 ? points : points.slice(0, firstProv + 1);
  const dashed = firstProv < 0 ? [] : points.slice(firstProv);
  const pts = (arr: typeof points, off: number) => arr.map((p, i) => `${x(i + off)},${y(p.v)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full max-w-lg" role="img" aria-label={label}>
        <polyline fill="none" stroke="currentColor" strokeWidth="2" points={pts(solid, 0)} />
        {dashed.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" opacity="0.6" points={pts(dashed, Math.max(0, firstProv))} />}
      </svg>
      <p className="text-xs text-muted-foreground">최대 {fmt(max)}{firstProv >= 0 ? " · 점선 = 잠정(수정될 수 있음)" : ""}</p>
    </div>
  );
}

async function UsagePageImpl({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const sp = await searchParams;
  const tenants = await db.tenant.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  const current = tenants.find((t) => t.id === sp.tenant) ?? tenants[0];
  const v = current ? await loadUsage(current.id) : null;
  const jobs = current ? await recentJobs(["analytics.collect"], { tenantId: current.id }) : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">사용량·시트 대시보드 (F3)</h1>
        <p className="text-sm text-muted-foreground">Claude Enterprise Analytics API로 수집한 사용량. 값이 없는 지표는 &quot;집계 대기&quot;로 두고, 수정될 수 있는 값은 &quot;잠정&quot;으로 표시합니다.</p>
      </div>

      <Card>
        <CardContent className="space-y-3 py-4">
          {tenants.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">테넌트</span>
              {tenants.map((t) => (
                <Link key={t.id} href={`?tenant=${t.id}`} className={`rounded px-2.5 py-1 ${t.id === current?.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{t.name}</Link>
              ))}
            </div>
          )}
          <CreateTenantForm />
        </CardContent>
      </Card>

      {current && (
        <Card>
          <CardContent className="py-3"><JobsPanel jobs={jobs} title="최근 수집 작업" /></CardContent>
        </Card>
      )}

      {!v && <p className="py-10 text-center text-muted-foreground">테넌트가 없습니다. 위에서 만들거나, 시연 데이터는 <code>npm run seed:usage-demo</code>로 넣으세요.</p>}

      {v && (
        <>
          {v.isSeed && <p className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">시연 데이터 — 공식 스키마 모양으로 만든 가상 값입니다. 실제 고객 데이터가 아닙니다 (F3-78).</p>}
          {!v.isSeed && <p className="rounded border px-3 py-2 text-xs text-muted-foreground">실키로 검증되지 않았습니다. 응답 모양은 공식 레퍼런스를 따랐고, 400 오류 문구와 필드 의미(<code>amount</code>·<code>list_amount</code> 등)는 첫 실키 수집 때 재확인합니다 (F3-65·75).</p>}
          <p className="rounded border px-3 py-2 text-xs text-muted-foreground">Bedrock을 경유한 Claude Code 사용은 Analytics API에 잡히지 않습니다. 지출 한도 대비 소진율은 준비 중입니다 (F3-72·74).</p>

          <Card>
            <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2">
              <CardTitle className="text-sm">{v.tenant.name} — 수집 상태</CardTitle>
              {v.key ? (
                <Badge variant={v.key.status === "active" ? "default" : "destructive"}>{v.key.status === "active" ? "키 정상" : v.key.status === "invalid" ? "키 확인 필요" : "키 폐기됨"}</Badge>
              ) : v.isSeed ? <Badge variant="secondary">시연</Badge> : <Badge variant="secondary">키 미등록</Badge>}
              {v.key?.lastCollectedAt && <span className="text-xs text-muted-foreground">마지막 수집 {kstStamp(v.key.lastCollectedAt)}</span>}
              {v.key && v.key.failCount > 0 && <span className="text-xs text-destructive">연속 실패 {v.key.failCount}회{v.key.lastError ? ` · ${v.key.lastError}` : ""}</span>}
            </CardHeader>
            <CardContent className="space-y-2">
              {v.isSeed ? <p className="text-xs text-muted-foreground">시연 테넌트는 키 없이 가상 데이터로 채워졌습니다. 삭제: <code>npm run seed:usage-demo -- --clean</code></p> : <KeyPanel tenantId={v.tenant.id} status={v.key?.status ?? null} last4={v.key?.last4 ?? null} hasKey={!!v.key} />}
              <GroupNames tenantId={v.tenant.id} groups={v.groupIds} />
            </CardContent>
          </Card>

          {!v.hasData && <p className="py-8 text-center text-muted-foreground">집계 대기 — 키를 등록하고 &quot;지금 수집&quot;을 실행하세요. 매일 자동 수집은 <code>npm run analytics:collect</code>를 작업 스케줄러에 등록합니다.</p>}

          {v.hasData && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label="시트 사용률 (30일 활성 ÷ 시트)" value={pct(v.seat?.utilization)} sub={v.seat ? `${v.seat.day} 기준 · 활성 ${v.seat.mau} / 시트 ${v.seat.assigned ?? "—"}${v.seat.provisional ? " · 잠정" : ""}` : undefined} />
                <Tile label="미사용 시트" value={v.seat?.unused == null ? "집계 대기" : `${v.seat.unused}석`} sub="시트 − 30일 활성 (명단은 실키 확인 후)" warn={(v.seat?.unused ?? 0) > 0 && (v.seat?.utilization ?? 1) < 0.5} />
                <Tile label="최근 일 활성 / 주간 활성" value={v.seat ? `${v.seat.dau} / ${v.seat.wau}` : "집계 대기"} sub={v.seat?.pending != null ? `대기 초대 ${v.seat.pending}명` : undefined} />
                <Tile label={`이번 달 비용${v.monthly.at(-1)?.provisional ? " (잠정)" : ""}`} value={v.monthly.length ? fmtUsd(v.monthly.at(-1)!.usd) : "집계 대기"} sub={v.monthly.at(-1)?.listUsd != null && Math.abs(v.monthly.at(-1)!.listUsd! - v.monthly.at(-1)!.usd) > 0.005 ? `정가 환산 ${fmtUsd(v.monthly.at(-1)!.listUsd!)}` : undefined} />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm">일별 활성 사용자 추이</CardTitle></CardHeader>
                  <CardContent><Line points={v.activity.map((a) => ({ v: a.dau, provisional: a.provisional }))} label="일별 활성 사용자" fmt={(n) => `${n}명`} /></CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm">일별 비용 추이 (최근 40일)</CardTitle></CardHeader>
                  <CardContent><Line points={v.daily.map((d) => ({ v: d.usd, provisional: d.provisional }))} label="일별 비용" fmt={fmtUsd} /></CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">월별 비용·토큰</CardTitle></CardHeader>
                <CardContent>
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground"><tr><th>월</th><th>비용</th><th>입력 토큰</th><th>출력 토큰</th><th></th></tr></thead>
                    <tbody>
                      {v.monthly.map((m) => (
                        <tr key={m.month} className="border-t"><td className="py-1">{m.month}</td><td className="tabular-nums">{fmtUsd(m.usd)}</td><td className="tabular-nums">{tok(m.inputTokens)}</td><td className="tabular-nums">{tok(m.outputTokens)}</td><td>{m.provisional ? <Badge variant="secondary">잠정</Badge> : <Badge>확정에 가까움</Badge>}</td></tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-xs text-muted-foreground">비용은 월 마감 후 약 7일까지 수정될 수 있습니다. 청구서 수준의 합계는 마감 7일이 지난 달만 쓰세요.{v.truncated ? " 그룹 분해가 상위 100개에서 잘린 날이 있어 일부 생략된 값입니다." : ""}</p>
                </CardContent>
              </Card>

              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm">부서(RBAC 그룹)별 비용·토큰 — 최근 30일</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {shares(v.byGroup.map((g) => ({ ...g, value: g.usd }))).map((g) => (
                      <div key={g.id ?? "none"}>
                        <div className="flex justify-between"><span>{g.label}</span><span className="tabular-nums">{fmtUsd(g.usd)} · {tok(g.tokens)} 토큰 ({pct(g.share)})</span></div>
                        <Bar value={g.share} />
                      </div>
                    ))}
                    {v.byGroup.length === 0 && <p className="text-muted-foreground">집계 대기</p>}
                    <p className="text-muted-foreground">그룹은 겹칠 수 있어 합계가 전체보다 클 수 있습니다. 그룹이 없는 사용자는 &quot;미분류&quot;입니다.</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-sm">모델 비중 — 최근 30일 비용</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {shares(v.byModel.map((m) => ({ ...m, value: m.usd }))).map((m) => (
                      <div key={m.model}><div className="flex justify-between"><span>{m.model}</span><span className="tabular-nums">{fmtUsd(m.usd)} ({pct(m.share)})</span></div><Bar value={m.share} /></div>
                    ))}
                    {v.byModel.length === 0 && <p className="text-muted-foreground">집계 대기</p>}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">상위 지출자 — 비용 점검용{v.topSpenders[0] ? ` (${v.topSpenders[0].period})` : ""}</CardTitle></CardHeader>
                <CardContent>
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground"><tr><th>사용자</th><th>비용</th><th>토큰</th></tr></thead>
                    <tbody>
                      {v.topSpenders.map((s, i) => <tr key={i} className="border-t"><td className="py-1">{s.email}</td><td className="tabular-nums">{fmtUsd(s.usd)}{s.provisional ? " (잠정)" : ""}</td><td className="tabular-nums">{tok(s.tokens)}</td></tr>)}
                    </tbody>
                  </table>
                  {v.topSpenders.length === 0 && <p className="text-xs text-muted-foreground">집계 대기</p>}
                  <p className="mt-1 text-xs text-muted-foreground">운영자 콘솔에서는 이메일을 마스킹합니다. 개인 단위 점수·순위는 매기지 않고 비용 점검 용도로만 씁니다. 이메일·이름은 {v.tenant.retentionMonths}개월 뒤 지워집니다 (F3-76).</p>
                </CardContent>
              </Card>

              <div className="grid gap-4 md:grid-cols-3">
                {([["project", "프로젝트"], ["skill", "Skill"], ["connector", "커넥터"]] as const).map(([k, label]) => (
                  <Card key={k}>
                    <CardHeader className="pb-2"><CardTitle className="text-sm">{label} 채택 (30일, 고유 사용자)</CardTitle></CardHeader>
                    <CardContent className="space-y-1 text-xs">
                      {v.adoption[k].map((a) => (
                        <div key={a.key} className="flex justify-between gap-2 border-b py-0.5 last:border-0"><span className="truncate">{a.name}</span><span className="tabular-nums text-muted-foreground">{a.users}명{a.activity != null ? ` · ${a.activity}회` : ""}</span></div>
                      ))}
                      {v.adoption[k].length === 0 && <p className="text-muted-foreground">집계 대기</p>}
                    </CardContent>
                  </Card>
                ))}
              </div>
              {v.adoptionDay && <p className="text-xs text-muted-foreground">채택 현황은 {v.adoptionDay}까지 30일 롤업입니다(고유 사용자 수는 일별 합산이 되지 않아 롤업 값을 그대로 둡니다).</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default definePage("/usage", ROLES.operator, UsagePageImpl);
