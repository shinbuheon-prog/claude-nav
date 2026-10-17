import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { aiAvailable } from "@/lib/ai/provider";
import { AskPanel } from "./ui";
// DB를 읽는 운영자 콘솔: 빌드 시점에 굳히지 않고 요청마다 렌더링한다 (cacheComponents를 끈 뒤 되돌림)
export const dynamic = "force-dynamic";

async function AskPageImpl() {
  const [gold, official, recent] = await Promise.all([
    db.content.count({ where: { status: "published", type: "faq" } }),
    db.officialDoc.count({ where: { code: { not: null } } }),
    db.inquiry.findMany({ orderBy: { createdAt: "desc" }, take: 10, select: { id: true, question: true, stage: true, verdict: true, createdAt: true } }),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">문의 테스트 (F1)</h1>
        <p className="text-sm text-muted-foreground">
          Gold FAQ {gold}건 · 공식 근거 인덱스 {official}건 · AI 키 {aiAvailable() ? "있음" : "없음(직반환 경로만 동작)"} · 흐름: 캐시 → 후보 20 → 유사도 ≥0.6 직반환 → Sonnet 생성(후보 8) → 인용 검증 (F1-21)
        </p>
      </div>
      <AskPanel recent={recent.map((r) => ({ ...r, createdAt: r.createdAt.toISOString().slice(11, 16) }))} />
    </div>
  );
}

export default definePage("/ask", ROLES.operator, AskPageImpl);
