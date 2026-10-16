import { prisma } from "@/lib/db";
import { similarContents } from "@/lib/ingest/pipeline";
import { applyMask, type MaskHint } from "@/lib/masking";
import { ReviewCard } from "./ui";

const PAGE = 15;

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ asset?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const where = { status: "pending" as const, ...(sp.asset ? { assetId: sp.asset } : {}) };
  const [total, items] = await Promise.all([
    prisma.qaCandidate.count({ where }),
    prisma.qaCandidate.findMany({ where, include: { asset: true }, orderBy: [{ confidence: "desc" }, { createdAt: "asc" }], skip: (page - 1) * PAGE, take: PAGE }),
  ]);
  const withSimilar = await Promise.all(
    items.map(async (c) => ({
      c,
      similar: await similarContents(c.question.replace(/^\[질문 복원 필요\]\s*/, "")).catch(() => []),
      maskedAnswer: applyMask(c.answer, ((c.maskHints as MaskHint[] | null) ?? [])),
    })),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">검수 큐 (Silver → Gold)</h1>
          <p className="text-sm text-muted-foreground">대기 {total}건 · 신뢰도 높은 순. 승인 조건: 마스킹 확인 체크, 시효 항목은 valid_from, 질문 문장 복원 (R1-5 · R2-16 · P2)</p>
        </div>
        <div className="text-sm text-muted-foreground">{page} / {Math.max(1, Math.ceil(total / PAGE))} 페이지 {page > 1 && <a className="underline ml-2" href={`?page=${page - 1}${sp.asset ? `&asset=${sp.asset}` : ""}`}>이전</a>} {page * PAGE < total && <a className="underline ml-2" href={`?page=${page + 1}${sp.asset ? `&asset=${sp.asset}` : ""}`}>다음</a>}</div>
      </div>
      {withSimilar.map(({ c, similar, maskedAnswer }) => (
        <ReviewCard
          key={c.id}
          candidate={{
            id: c.id,
            question: c.question,
            answer: c.answer,
            maskedAnswer,
            category: c.category ?? "기능",
            confidence: c.confidence ?? 0,
            needsValidityTag: c.needsValidityTag,
            validityHints: (c.validityHints as string[] | null) ?? [],
            maskHints: ((c.maskHints as MaskHint[] | null) ?? []),
            source: `${c.asset.filename} · p.${c.pageNo}`,
            docDate: c.asset.docDate ? c.asset.docDate.toISOString().slice(0, 10) : "",
            meta: (c.meta as { qNums?: number[]; verdict?: string; draftBy?: string | null; reviewNote?: string | null } | null) ?? null,
          }}
          similar={similar.map((s) => ({ id: s.id, title: s.title, sim: Number(s.sim) }))}
        />
      ))}
      {items.length === 0 && <p className="py-10 text-center text-muted-foreground">대기 중인 후보가 없습니다.</p>}
    </div>
  );
}
