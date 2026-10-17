import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { aiAvailable } from "@/lib/ai/provider";
import { isBulkEligible } from "@/lib/review/gates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { IngestForms, AssetRowActions, CheckDocsButton, IgnoreCandidateButton } from "./ui";
import { MAX_FAILS } from "@/lib/docs/check";
import { kstStamp } from "@/lib/utils";
import { localPathIngestEnabled } from "@/lib/ingest/local";
import { JobsPanel } from "@/components/jobs-panel";
import { activeDecomposeAssetIds, recentJobs } from "@/lib/jobs/view";
// DB를 읽는 운영자 콘솔: 빌드 시점에 굳히지 않고 요청마다 렌더링한다 (cacheComponents를 끈 뒤 되돌림)
export const dynamic = "force-dynamic";


async function AssetsPageImpl() {
  const decomposing = await activeDecomposeAssetIds();
  const jobs = await recentJobs(["ingest.parse", "ai.decompose", "docs.check"]);
  const assets = await db.asset.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { candidates: true, pages: true } } },
  });
  // 파일별 대기 건수와 일괄 승인 대상 건수. 대상 판정은 승인 버튼이 쓰는 것과 같은 함수다.
  const pending = await db.qaCandidate.findMany({
    where: { status: "pending" },
    select: { assetId: true, status: true, needsValidityTag: true, question: true, answer: true, maskHints: true, confidence: true, meta: true, appliesTo: true },
  });
  const pendingByAsset: Record<string, number> = {};
  const bulkByAsset: Record<string, number> = {};
  const unspecifiedByAsset: Record<string, number> = {};
  for (const c of pending) {
    pendingByAsset[c.assetId] = (pendingByAsset[c.assetId] ?? 0) + 1;
    if (c.appliesTo.length === 0) unspecifiedByAsset[c.assetId] = (unspecifiedByAsset[c.assetId] ?? 0) + 1;
    if (isBulkEligible(c)) bulkByAsset[c.assetId] = (bulkByAsset[c.assetId] ?? 0) + 1;
  }

  const [docs, cands, candTotal, changeCounts] = await Promise.all([
    db.officialDoc.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, title: true, url: true, watch: true, lastFetched: true, failCount: true, lastError: true, effectiveOn: true } }),
    db.officialDocCandidate.findMany({ where: { status: "new" }, orderBy: { discoveredAt: "desc" }, take: 12 }),
    db.officialDocCandidate.count({ where: { status: "new" } }),
    db.officialDocChange.groupBy({ by: ["docId"], _count: { _all: true } }),
  ]);
  const changesByDoc = new Map(changeCounts.map((c) => [c.docId, c._count._all]));
  const watched = docs.filter((d) => d.watch);
  const failing = watched.filter((d) => d.failCount > 0);
  const newest = watched.map((d) => d.lastFetched?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">자산 (Bronze)</h1>
        <p className="text-sm text-muted-foreground">원본은 읽기 전용. 등록하면 사본을 객체 저장소에 두고, 파싱 작업이 페이지 단위로 읽는다 (R1-3 · R2-18).</p>
      </div>
      <IngestForms localIngest={localPathIngestEnabled()} />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">등록된 파일 {assets.length}건 {aiAvailable() ? "" : "· AI 분해는 API 키 입력 후 가능"}</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-1">파일</th><th>형식</th><th>문서 날짜</th><th>페이지</th><th>상태</th><th>후보(대기)</th><th></th></tr>
            </thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id} className="border-t align-top">
                  <td className="py-2 pr-2 max-w-[360px] break-all">{a.filename}{a.error && <div className="text-xs text-destructive">{a.error.slice(0, 160)}</div>}</td>
                  <td>{a.kind}</td>
                  <td className="tabular-nums">{a.docDate ? a.docDate.toISOString().slice(0, 10) : "—"}</td>
                  <td className="tabular-nums">{a._count.pages}</td>
                  <td><Badge variant={a.status === "failed" ? "destructive" : a.status === "decomposed" ? "default" : "secondary"}>{a.status}</Badge></td>
                  <td className="tabular-nums">{a._count.candidates} ({pendingByAsset[a.id] ?? 0})</td>
                  <td><AssetRowActions assetId={a.id} status={a.status} pending={pendingByAsset[a.id] ?? 0} bulk={bulkByAsset[a.id] ?? 0} unspecified={unspecifiedByAsset[a.id] ?? 0} aiReady={aiAvailable()} decomposing={decomposing.has(a.id)} /></td>
                </tr>
              ))}
              {assets.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-muted-foreground">아직 없습니다. 위에서 76문항 매핑부터 들여오세요.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="py-3"><JobsPanel jobs={jobs} title="최근 작업 (파일 파싱 · AI 분해 · 공식 문서 확인)" /></CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0 pb-2">
          <CardTitle className="text-sm">공식 문서 변경 감시 (RV-38~42) — 감시 {watched.length}건 · 마지막 확인 {newest ? kstStamp(new Date(newest)) : "아직 없음"}</CardTitle>
          <CheckDocsButton />
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <p className="text-muted-foreground">
            첫 수집이 기준선입니다. 이후 본문이 바뀌면 인용한 FAQ가 검수 큐의 &quot;재확인&quot; 탭에 모입니다(게시는 유지). 매일 자동 실행은 <code>docs/QUICK_REF.md</code>의 작업 스케줄러 안내를 따르세요.
          </p>
          {failing.length > 0 && (
            <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">
              수집 실패: {failing.map((d) => `${d.code ?? d.url} ${d.failCount}회${d.failCount >= MAX_FAILS ? "(건너뜀 — 지금 확인으로 재시도)" : ""} · ${d.lastError ?? ""}`).join(" / ")}
            </p>
          )}
          <details>
            <summary className="cursor-pointer text-muted-foreground">감시 대상 {docs.length}건 상세</summary>
            <table className="mt-1 w-full">
              <thead className="text-left text-muted-foreground"><tr><th>코드</th><th>문서</th><th>마지막 수집</th><th>변경 이력</th><th>상태</th></tr></thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id} className="border-t">
                    <td className="py-1 pr-2">{d.code}</td>
                    <td className="max-w-[420px] truncate pr-2"><a className="underline" href={d.url} target="_blank" rel="noreferrer">{d.title}</a></td>
                    <td className="tabular-nums">{d.lastFetched ? kstStamp(d.lastFetched) : "—"}</td>
                    <td className="tabular-nums">{changesByDoc.get(d.id) ?? 0}건</td>
                    <td>
                      {!d.watch ? <Badge variant="outline">고정 근거(감시 안 함)</Badge> : d.failCount >= MAX_FAILS ? <Badge variant="destructive">건너뜀</Badge> : d.failCount > 0 ? <Badge variant="secondary">실패 {d.failCount}회</Badge> : d.lastFetched ? <Badge>정상</Badge> : <Badge variant="secondary">미수집</Badge>}
                      {d.effectiveOn ? <span className="ml-1 text-muted-foreground">발효 {d.effectiveOn}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <div>
            <div className="mb-1 font-medium">
              신규 공식 문서 후보 {candTotal}건{" "}
              <span className="font-normal text-muted-foreground">— support llms.txt의 Team and Enterprise plans · Identity management · Claude Cowork 구역에서 아직 등록되지 않은 글. 자동 인용·FAQ 생성은 없습니다 (RV-39)</span>
            </div>
            {cands.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 border-t py-0.5">
                <span className="truncate"><a className="underline" href={c.url} target="_blank" rel="noreferrer">{c.title}</a> <span className="text-muted-foreground">· {c.section}</span></span>
                <IgnoreCandidateButton id={c.id} />
              </div>
            ))}
            {candTotal > cands.length && <p className="text-muted-foreground">외 {candTotal - cands.length}건</p>}
            {candTotal === 0 && <p className="text-muted-foreground">없음 (확인을 한 번 실행하면 채워집니다)</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default definePage("/assets", ROLES.operator, AssetsPageImpl);
