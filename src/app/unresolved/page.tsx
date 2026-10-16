import { prisma } from "@/lib/db";
import { ResolveCard } from "./ui";

export default async function UnresolvedPage() {
  const items = await prisma.inquiry.findMany({ where: { status: "needs_review" }, orderBy: { createdAt: "desc" }, take: 50 });
  const faqs = await prisma.content.findMany({ where: { status: "published", type: "faq" }, select: { id: true, title: true }, orderBy: { publishedAt: "desc" }, take: 200 });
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
