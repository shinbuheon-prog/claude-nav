import Link from "next/link";
import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { budgetStatus, hasApiKey, MODELS } from "@/lib/ai/client";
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
  const b = budgetStatus();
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
          <CardTitle className="text-sm">AI 호출 상태 (R1-2 · R2-12)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <div>
            API 키:{" "}
            {hasApiKey() ? (
              <Badge>설정됨</Badge>
            ) : (
              <Badge variant="destructive">없음 — .env.local의 ANTHROPIC_API_KEY를 직접 입력하세요. 파싱·76문항 들여오기·검수는 키 없이 동작합니다.</Badge>
            )}
          </div>
          <div>
            모델: 분해 <code>{MODELS.bulk}</code> · 답변 <code>{MODELS.answer}</code>
          </div>
          <div>
            오늘 사용: ${b.usd.toFixed(4)} / 상한 ${b.limitUsd} · 호출 {b.calls}회 · 토큰 {b.tokensIn}/{b.tokensOut}{" "}
            <span className="text-muted-foreground">(단가 라벨: 답변 실측 · 분해 {b.priceLabel})</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default definePage("/", ROLES.operator, HomeImpl);
