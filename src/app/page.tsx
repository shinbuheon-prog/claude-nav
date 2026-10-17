import Link from "next/link";
import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { aiStatus } from "@/lib/ai/provider";
import { getAiProvider } from "@/lib/ai/provider";
import { usageSummary } from "@/lib/ai/meter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { pendingReconfirmCount } from "@/lib/docs/reconfirm";
// DB를 읽는 운영자 콘솔: 빌드 시점에 굳히지 않고 요청마다 렌더링한다 (cacheComponents를 끈 뒤 되돌림)
export const dynamic = "force-dynamic";


async function HomeImpl() {
  const [assets, pending, accepted, rejected, published, reconfirm] = await Promise.all([
    db.asset.count(),
    db.qaCandidate.count({ where: { status: "pending" } }),
    db.qaCandidate.count({ where: { status: "accepted" } }),
    db.qaCandidate.count({ where: { status: "rejected" } }),
    db.content.count({ where: { status: "published" } }),
    pendingReconfirmCount(),
  ]);
  const ai = aiStatus();
  const u = await usageSummary();
  const provider = ai.provider ? getAiProvider() : null;
  const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(micro < 10_000 ? 4 : 2)}`;
  const tiles = [
    ["자산 파일", assets, "/assets"],
    ["검수 대기", pending, "/review"],
    ["승인", accepted, "/contents"],
    ["반려", rejected, "/review"],
    ["공용 FAQ (Gold)", published, "/contents"],
    ["재확인 대기 (원문 변경)", reconfirm, "/review?batch=reconfirm"],
  ] as const;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">F6 자산화 파이프라인 — v0</h1>
        <p className="text-sm text-muted-foreground">원본(Bronze) → AI 분해·마스킹 후보(Silver) → 사람 승인(Gold). 승인은 사람만, 출처 없는 Gold는 없다.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {tiles.map(([label, n, href]) => (
          <Link key={label} href={href}>
            <Card className="hover:bg-muted/40">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-semibold tabular-nums ${label.startsWith("재확인") && n > 0 ? "text-destructive" : ""}`}>{n}</div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">AI 호출 상태 (ADR-003·010)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div>
            제공자: {ai.provider ? <code>{ai.provider}</code> : <Badge variant="destructive">설정 오류</Badge>}{" "}
            {ai.available ? <Badge>호출 가능</Badge> : <Badge variant="destructive">호출 불가 — {ai.error ?? "키·설정이 없습니다(파싱·76문항 들여오기·검수는 키 없이 동작합니다)"}</Badge>}
          </div>
          {provider && (
            <div>
              모델: 분해 <code>{provider.modelFor("bulk") || "미설정"}</code> · 답변 <code>{provider.modelFor("answer") || "미설정"}</code>
            </div>
          )}
          <div>
            오늘(KST) 전체 {usd(u.today.micro)} / 상한 {usd(u.today.limitMicro)} · 호출 {u.today.calls}회 · 토큰 {u.today.tokensIn}/{u.today.tokensOut}{" "}
            <span className="text-muted-foreground">{u.today.estimate ? "(추정 단가 포함)" : "(실측 단가)"}</span>
          </div>
          {u.tenants.length > 0 && (
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground"><tr><th>이번 달 (KST)</th><th>호출</th><th>토큰 입/출</th><th>비용</th><th>월 상한</th></tr></thead>
              <tbody>
                {u.tenants.map((t) => (
                  <tr key={t.tenantId ?? "internal"} className="border-t">
                    <td className="py-1">{t.name}</td>
                    <td className="tabular-nums">{t.calls}</td>
                    <td className="tabular-nums">{t.tokensIn}/{t.tokensOut}</td>
                    <td className={`tabular-nums ${t.limitMicro && t.micro >= t.limitMicro * 0.8 ? "text-destructive" : ""}`}>{usd(t.micro)}{t.estimate ? " (추정)" : ""}</td>
                    <td className="tabular-nums">{t.limitMicro ? usd(t.limitMicro) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default definePage("/", ROLES.operator, HomeImpl);
