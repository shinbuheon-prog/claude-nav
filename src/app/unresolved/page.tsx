import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { ResolveCard } from "./ui";
// DB를 읽는 운영자 콘솔: 빌드 시점에 굳히지 않고 요청마다 렌더링한다 (cacheComponents를 끈 뒤 되돌림)
export const dynamic = "force-dynamic";

async function UnresolvedPageImpl() {
  const items = await db.inquiry.findMany({ where: { status: "needs_review" }, orderBy: { createdAt: "desc" }, take: 50 });
  const faqs = await db.content.findMany({ where: { status: "published", type: "faq" }, select: { id: true, title: true }, orderBy: { publishedAt: "desc" }, take: 200 });
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">미해결 질문 (F5 씨앗)</h1>
        <p className="text-sm text-muted-foreground">근거가 없어 답하지 못한 질문 {items.length}건. 답을 쓰면 검수 큐(Silver)로 가고, 기존 FAQ에 연결하면 그 질문이 동의어로 붙습니다 (F1-23 · F1-34).</p>
      </div>
      {items.map((i) => (
        <ResolveCard key={i.id} inquiry={{ id: i.id, question: i.question, stage: i.stage, createdAt: i.createdAt.toISOString().slice(0, 16).replace("T", " "), candidates: ((i.candidates as { title: string; score: number }[] | null) ?? []).slice(0, 3) }} faqs={faqs} />
      ))}
      {items.length === 0 && <p className="py-10 text-center text-muted-foreground">미해결 질문이 없습니다.</p>}
    </div>
  );
}

export default definePage("/unresolved", ROLES.operator, UnresolvedPageImpl);
