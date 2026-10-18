import { readyz } from "@/lib/health";
import { log } from "@/lib/log";

// 공개 엔드포인트(배포 준비 확인). 검사 이름과 통과 여부만 돌려준다 (docs/API.md).
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await readyz();
  for (const c of r.checks) if (!c.ok && c.blocking) log.error("readyz.fail", { check: c.name });
  return Response.json({ status: r.ready ? "ready" : "not_ready", checks: Object.fromEntries(r.checks.map((c) => [c.name, c.ok])) }, { status: r.ready ? 200 : 503, headers: { "cache-control": "no-store" } });
}
