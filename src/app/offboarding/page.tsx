import { definePage, ROLES } from "@/lib/auth/guard";
import { db } from "@/lib/tenancy";
import { JobsPanel } from "@/components/jobs-panel";
import { recentJobs } from "@/lib/jobs/view";
import { checkDeletionApproval, kstToday, renderDeletionCertificate } from "@/lib/offboarding/flow";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { kstStamp } from "@/lib/utils";
import { ApproveButton, CancelButton, ConfirmExportButton, StartOffboardingForm } from "./ui";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { requested: "대기", ready: "준비됨", approved: "승인됨", running: "삭제 중", completed: "완료", failed: "실패", cancelled: "취소" };

async function OffboardingPageImpl() {
  const [tenants, reqs, jobs] = await Promise.all([
    db.tenant.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, status: true } }),
    db.dataExport.findMany({ orderBy: { requestedAt: "desc" } }),
    recentJobs(["tenant.export", "tenant.delete"]),
  ]);
  const today = kstToday();
  const nameOf = new Map(tenants.map((t) => [t.id, t.name]));
  const byTenant = new Map<string, typeof reqs>();
  for (const r of reqs) byTenant.set(r.tenantRef, [...(byTenant.get(r.tenantRef) ?? []), r]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">테넌트 오프보딩</h1>
        <p className="text-sm text-muted-foreground">
          해지 통보 → 내보내기 → 고객 수령 확인 → 30일 유예 → <b>삭제(사람 승인)</b> → 증빙서. 삭제는 되돌릴 수 없고, 승인은 이 화면의 운영자만 할 수 있습니다(RB-10). 백업에서 사라지는 데는 최대 35일이 더 걸립니다.
        </p>
      </div>
      <Card>
        <CardContent className="py-4"><StartOffboardingForm tenants={tenants.filter((t) => t.status === "active")} today={today} /></CardContent>
      </Card>
      <Card><CardContent className="py-3"><JobsPanel jobs={jobs} title="최근 작업 (내보내기 · 삭제)" /></CardContent></Card>
      {[...byTenant.entries()].map(([ref, list]) => {
        const exp = list.find((r) => r.kind === "export");
        const del = list.find((r) => r.kind === "delete");
        const check = del && del.status === "requested" ? checkDeletionApproval(del, exp ? { status: exp.status, confirmedAt: exp.confirmedAt } : null, today) : null;
        const files = (exp?.manifest as { files?: { name: string; rows: number }[]; originals?: { count: number } } | null) ?? null;
        return (
          <Card key={ref}>
            <CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0 pb-2">
              <CardTitle className="text-sm">{nameOf.get(ref) ?? `삭제된 테넌트 (${ref.slice(0, 8)})`}</CardTitle>
              {exp && <Badge variant="secondary">내보내기 {STATUS[exp.status] ?? exp.status}</Badge>}
              {del && <Badge variant={del.status === "completed" ? "default" : "secondary"}>삭제 {STATUS[del.status] ?? del.status}</Badge>}
              {del && ["requested", "ready"].includes(del.status) && <CancelButton tenantId={ref} />}
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="text-muted-foreground">해지 통보 {del?.noticeDate?.toISOString().slice(0, 10) ?? "-"} · 삭제 가능일 {del?.notBefore?.toISOString().slice(0, 10) ?? "-"}</div>
              {exp?.lastError && <p className="text-destructive">내보내기 오류: {exp.lastError}</p>}
              {files && (
                <div>
                  내보내기 파일 {files.files?.filter((f) => f.name.endsWith(".json")).length ?? 0}개 표 · 행 {files.files?.filter((f) => f.name.endsWith(".json")).reduce((a, f) => a + f.rows, 0) ?? 0} · 원본 {files.originals?.count ?? 0}건{" "}
                  <span className="text-muted-foreground">(위치 {exp?.storagePrefix} — 고객 전달용 다운로드는 배포 단계에서 붙습니다)</span>
                </div>
              )}
              {exp && exp.status === "ready" && !exp.confirmedAt && <ConfirmExportButton id={exp.id} />}
              {exp?.confirmedAt && <div>고객 수령 확인 {kstStamp(exp.confirmedAt)}</div>}
              {del && del.status === "requested" && (
                <div className="flex flex-wrap items-center gap-2">
                  <ApproveButton id={del.id} disabled={!check?.ok} />
                  {check && !check.ok && <span className="text-muted-foreground">{check.reason}</span>}
                </div>
              )}
              {del?.lastError && <p className="text-destructive">삭제 오류: {del.lastError}</p>}
              {del?.status === "completed" && (
                <details>
                  <summary className="cursor-pointer text-muted-foreground">삭제 증빙서 보기</summary>
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-muted p-2">{renderDeletionCertificate(del)}</pre>
                </details>
              )}
            </CardContent>
          </Card>
        );
      })}
      {byTenant.size === 0 && <p className="py-6 text-center text-sm text-muted-foreground">진행 중인 오프보딩이 없습니다.</p>}
    </div>
  );
}

export default definePage("/offboarding", ROLES.operator, OffboardingPageImpl);
