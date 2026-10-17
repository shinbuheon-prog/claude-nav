import { definePage, ROLES } from "@/lib/auth/guard";
import { listEntities } from "@/lib/mask/entities";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { kstStamp } from "@/lib/utils";
import { AddEntityForm, RetireButton } from "./ui";

export const dynamic = "force-dynamic";

async function MaskingPageImpl() {
  const rows = await listEntities();
  const active = rows.filter((r) => r.status === "active");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">마스킹 사전</h1>
        <p className="text-sm text-muted-foreground">
          후보 본문에 이 이름이 있으면 &quot;고객사명&quot; 마스킹 후보로 잡고, 승인 때 남아 있으면 막습니다. 지우지 않고 퇴역시켜 이력을 남깁니다. 이름은 로그·감사 기록에 쓰지 않습니다(사전 자체가 민감 정보).
        </p>
      </div>
      {active.length === 0 && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          사전이 비어 있습니다 — 고객사명 자동 탐지가 꺼져 있어, 이메일·전화·&quot;○○님&quot; 패턴만 잡힙니다. 고객사명을 먼저 등록하세요.
        </p>
      )}
      <Card>
        <CardContent className="py-4"><AddEntityForm /></CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">활성 {active.length}건 · 퇴역 {rows.length - active.length}건</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">이름</th><th>상태</th><th>등록</th><th>메모</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-1.5">{r.name}</td>
                  <td><Badge variant={r.status === "active" ? "default" : "secondary"}>{r.status === "active" ? "활성" : "퇴역"}</Badge></td>
                  <td className="tabular-nums text-xs text-muted-foreground">{kstStamp(r.addedAt)}{r.retiredAt ? ` → ${kstStamp(r.retiredAt)}` : ""}</td>
                  <td className="text-xs text-muted-foreground">{r.note ?? ""}</td>
                  <td>{r.status === "active" && <RetireButton id={r.id} />}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">아직 없습니다.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

export default definePage("/masking", ROLES.operator, MaskingPageImpl);
