import { healthz } from "@/lib/health";
import { log } from "@/lib/log";

// 공개 엔드포인트(ECS·로드밸런서 상태 확인). 세션 게이트 밖이며 비밀·테넌트 정보를 내보내지 않는다 (docs/API.md).
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await healthz();
  if (!r.ok) log.error("healthz.fail", { check: "db" });
  return Response.json({ status: r.ok ? "ok" : "degraded" }, { status: r.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
