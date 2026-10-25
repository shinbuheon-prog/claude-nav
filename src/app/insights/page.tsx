import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeLive, accuracy, ratio, MIN_ACCURACY_SAMPLE } from "@/lib/insights/metrics";
import { loadSnapshots } from "@/lib/insights/snapshot";
import { TIER_LABEL } from "@/lib/trust";
import { definePage, ROLES } from "@/lib/auth/guard";

// DB를 읽는 운영자 콘솔: 요청마다 렌더링한다
export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v == null ? "집계 대기" : `${Math.round(v * 100)}%`);

function Bar({ value }: { value: number | null }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded bg-muted">
      <div className="h-full bg-primary" style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
    </div>
  );
}

function Tile({ label, value, sub, href, warn }: { label: string; value: string; sub?: string; href?: string; warn?: boolean }) {
  const body = (
    <Card className={href ? "hover:bg-muted/40" : ""}>
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className={`text-2xl font-semibold tabular-nums ${warn ? "text-destructive" : ""}`}>{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

/** 스냅샷 추이를 선으로 그린다. 점이 2개 미만이면 그리지 않는다 (추정치를 만들지 않음). */
function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return <p className="text-xs text-muted-foreground">집계 대기 — 일별 스냅샷이 2일치 이상 쌓이면 추이가 그려집니다 (현재 {points.length}일).</p>;
  const w = 320, h = 60, max = Math.max(...points, 1), min = Math.min(...points, 0);
  const x = (i: number) => (i / (points.length - 1)) * (w - 8) + 4;
  const y = (v: number) => h - 6 - ((v - min) / Math.max(1, max - min)) * (h - 12);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full max-w-md" role="img" aria-label="Gold 건수 추이">
      <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      {points.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill="currentColor" />)}
    </svg>
  );
}

async function InsightsPageImpl() {
  const [live, snaps] = await Promise.all([computeLive(), loadSnapshots(90)]);
  const r = live.raw;
  const provided = ratio(r.provided30, r.inquiries30);
  const acc = accuracy(r.verdictCorrect, r.verdictIncorrect);
  const conv = ratio(r.unresolvedConverted, r.unresolvedTotal);
  const officialCov = r.officialDenominator ? ratio(r.officialCited ?? 0, r.officialDenominator) : null;
  const chapters = Object.entries(r.chapter).sort((a, b) => a[0].localeCompare(b[0], "ko"));
  const tierTotal = r.tiers.A + r.tiers.B + r.tiers.C + r.tiers.D;
  const answerTierTotal = live.answerTiers.A + live.answerTiers.B + live.answerTiers.C;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">지식 자산 현황 (RV-49~52)</h1>
        <p className="text-sm text-muted-foreground">
          쌓인 FAQ가 얼마나 믿을 만하고 얼마나 쓰이는지. 값이 없는 지표는 &quot;집계 대기&quot;로 두고 추정치를 만들지 않습니다. 일별 스냅샷 {snaps.length}일치 · 현재 값은 실시간.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="공용 FAQ (Gold)" value={String(r.gold)} sub={`이번 주 +${r.goldNewThisWeek}`} href="/contents" />
        <Tile label="재확인 대기 (원문 변경)" value={String(r.reconfirmPending)} sub="검수 큐 → 재확인 탭" href="/review?batch=reconfirm" warn={r.reconfirmPending > 0} />
        <Tile label="시효 임박 / 초과" value={`${r.dueSoon} / ${r.overdue}`} sub="검토 주기 기준 (14일 이내 임박)" warn={r.overdue > 0} />
        <Tile label="답변 제공률 (30일)" value={pct(provided)} sub={`문의 ${r.inquiries30}건 중 ${r.provided30}건 답변`} />
        <Tile
          label="판정 정확도"
          value={acc.value == null ? (acc.sample === 0 ? "집계 대기" : "표본 부족") : pct(acc.value)}
          sub={`사람 판정 표본 ${acc.sample}건${acc.insufficient && acc.sample > 0 ? ` (${MIN_ACCURACY_SAMPLE}건 미만)` : ""} · 보류 ${r.verdictHold}건 제외`}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        답변 제공률은 &quot;답을 낸 비율&quot;일 뿐 맞는지는 말해 주지 않습니다. 맞는지는 판정 정확도(문의 테스트의 O/X 판정 표본)로 따로 봅니다 (RV-62).
      </p>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Gold 건수 추이 (일별 스냅샷)</CardTitle></CardHeader>
        <CardContent><Spark points={snaps.map((s) => s.metrics.gold)} /></CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">장(카테고리)별 커버리지 — 76문항 매핑 문서의 문항 번호 기준</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {chapters.map(([name, v]) => (
              <div key={name}>
                <div className="flex justify-between text-xs"><span>{name}</span><span className="tabular-nums">{v.covered} / {v.total} ({pct(ratio(v.covered, v.total))})</span></div>
                <Bar value={ratio(v.covered, v.total)} />
              </div>
            ))}
            {chapters.length === 0 && <p className="text-xs text-muted-foreground">집계 대기 — 76문항 들여오기 후 표시됩니다.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">공식 커버리지 — llms.txt 세 구역 대비 인용 비율 (RV-50)</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {r.officialDenominator ? (
              <>
                <div className="flex justify-between text-xs"><span>인용한 공식 글 / 구역 전체 글</span><span className="tabular-nums">{r.officialCited ?? 0} / {r.officialDenominator} ({pct(officialCov)})</span></div>
                <Bar value={officialCov} />
                <p className="text-xs text-muted-foreground">{live.officialAsOf} 스냅샷 기준. Team and Enterprise plans · Identity management · Claude Cowork 구역.</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">집계 대기 — <code>npm run docs:check</code>(또는 자산 화면의 &quot;지금 확인&quot;) 실행 후 일별 스냅샷에 채워집니다.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">출처 등급 구성 (RV-46)</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(["A", "B", "C", "D"] as const).map((t) => (
              <div key={t}>
                <div className="flex justify-between"><span>Gold · {TIER_LABEL[t]}</span><span className="tabular-nums">{r.tiers[t]}건 ({pct(ratio(r.tiers[t], tierTotal))})</span></div>
                <Bar value={ratio(r.tiers[t], tierTotal)} />
              </div>
            ))}
            <div className="border-t pt-2">
              <div className="mb-1 text-muted-foreground">최근 30일 답변의 전체 등급 (인용 중 최저 등급)</div>
              {answerTierTotal === 0 ? <p className="text-muted-foreground">집계 대기 — 답변 이력이 없습니다.</p> : (["A", "B", "C"] as const).map((t) => <div key={t} className="flex justify-between"><span>{TIER_LABEL[t]}</span><span className="tabular-nums">{live.answerTiers[t]}건</span></div>)}
            </div>
            <p className="text-muted-foreground">재확인 대기 중인 A는 B로 일시 강등되어 집계됩니다 (RV-60).</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">미해결 → FAQ 전환율</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="text-2xl font-semibold tabular-nums">{pct(conv)}</div>
            <p className="text-xs text-muted-foreground">
              미해결 문의 {r.unresolvedTotal}건 중 FAQ가 된 것 {r.unresolvedConverted}건(기존 FAQ 연결 + 승인된 후보). 검수 대기 중인 후보 {r.unresolvedCandidatePending}건은 아직 포함하지 않습니다.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">가장 많이 인용된 FAQ Top 10 (30일)</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            {live.topCited.map((t, i) => <div key={t.contentId} className="flex justify-between gap-2 border-b py-0.5 last:border-0"><span className="truncate">{i + 1}. {t.title}</span><span className="tabular-nums text-muted-foreground">{t.count}회</span></div>)}
            {live.topCited.length === 0 && <p className="text-muted-foreground">집계 대기 — 인용된 답변이 없습니다.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">자주 미해결된 질문 Top 10 (같은 질문은 묶음)</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            {live.topUnresolved.map((t, i) => <div key={i} className="flex justify-between gap-2 border-b py-0.5 last:border-0"><span className="truncate">{i + 1}. {t.question}</span><span className="tabular-nums text-muted-foreground">{t.count}회</span></div>)}
            {live.topUnresolved.length === 0 && <p className="text-muted-foreground">집계 대기 — 미해결 질문이 없습니다.</p>}
            <Link href="/unresolved" className="block pt-1 underline text-muted-foreground">미해결 질문 처리 →</Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default definePage("/insights", ROLES.operator, InsightsPageImpl);
