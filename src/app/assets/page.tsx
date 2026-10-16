import { prisma } from "@/lib/db";
import { hasApiKey } from "@/lib/ai/client";
import { isBulkEligible } from "@/lib/review/gates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { IngestForms, AssetRowActions } from "./ui";
// DB를 읽는 운영자 콘솔: 빌드 시점에 굳히지 않고 요청마다 렌더링한다 (cacheComponents를 끈 뒤 되돌림)
export const dynamic = "force-dynamic";


export default async function AssetsPage() {
  const assets = await prisma.asset.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { candidates: true, pages: true } } },
  });
  // 파일별 대기 건수와 일괄 승인 대상 건수. 대상 판정은 승인 버튼이 쓰는 것과 같은 함수다.
  const pending = await prisma.qaCandidate.findMany({
    where: { status: "pending" },
    select: { assetId: true, status: true, needsValidityTag: true, question: true, answer: true, maskHints: true, confidence: true, meta: true },
  });
  const pendingByAsset: Record<string, number> = {};
  const bulkByAsset: Record<string, number> = {};
  for (const c of pending) {
    pendingByAsset[c.assetId] = (pendingByAsset[c.assetId] ?? 0) + 1;
    if (isBulkEligible(c)) bulkByAsset[c.assetId] = (bulkByAsset[c.assetId] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">자산 (Bronze)</h1>
        <p className="text-sm text-muted-foreground">원본은 읽기 전용. 등록하면 사본을 data/uploads에 두고 페이지 단위로 파싱한다 (R1-3 · R2-18).</p>
      </div>
      <IngestForms />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">등록된 파일 {assets.length}건 {hasApiKey() ? "" : "· AI 분해는 API 키 입력 후 가능"}</CardTitle></CardHeader>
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
                  <td><AssetRowActions assetId={a.id} status={a.status} pending={pendingByAsset[a.id] ?? 0} bulk={bulkByAsset[a.id] ?? 0} aiReady={hasApiKey()} /></td>
                </tr>
              ))}
              {assets.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-muted-foreground">아직 없습니다. 위에서 76문항 매핑부터 들여오세요.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
