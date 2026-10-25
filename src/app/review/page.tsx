import Link from "next/link";
import { db } from "@/lib/tenancy";
import { definePage, ROLES } from "@/lib/auth/guard";
import { similarContents } from "@/lib/review/approval";
import { classifyCandidate, type Batch } from "@/lib/review/gates";
import { entityDictionaryEmpty } from "@/lib/mask/entities";
import { applyMask, type MaskHint } from "@/lib/masking";
import { listReconfirmGroups, pendingReconfirmCount } from "@/lib/docs/reconfirm";
import { ReviewCard } from "./ui";
import { ReconfirmGroupCard } from "./reconfirm-ui";

export const dynamic = "force-dynamic";

const PAGE = 15;
type TabKey = "all" | Batch | "reconfirm";
const TABS: { key: TabKey; label: string; hint: string }[] = [
  { key: "all", label: "전체", hint: "" },
  { key: "bulk", label: "일괄 승인 대상", hint: "확정된 즉답, 플래그 없음. 자산 화면의 일괄 승인 버튼이 이 묶음만 올린다" },
  { key: "check", label: "개별 확인", hint: "시효·마스킹 후보, 확정되지 않은 문구, 낮은 신뢰도, 검수 메모" },
  { key: "hold", label: "보류·반려 권장", hint: "내부 확인·시산 판정, 반려·병합·재작성 메모" },
  { key: "reconfirm", label: "재확인", hint: "인용한 공식 문서 원문이 바뀐 게시 FAQ. 변경 내용을 보고 영향 없음으로 해소하거나 개정 후보를 만든다 (게시는 유지, 자동 해소 없음)" },
];

async function ReviewPageImpl({ searchParams }: { searchParams: Promise<{ asset?: string; page?: string; batch?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const batch: TabKey = sp.batch === "bulk" || sp.batch === "check" || sp.batch === "hold" || sp.batch === "reconfirm" ? sp.batch : "all";
  const [reconfirmCount, groups] = await Promise.all([pendingReconfirmCount(), batch === "reconfirm" ? listReconfirmGroups() : Promise.resolve([])]);
  const dictEmpty = await entityDictionaryEmpty();
  const where = { status: "pending" as const, ...(sp.asset ? { assetId: sp.asset } : {}) };

  // v0 규모(수십~수백 건)에서는 전부 읽어 분류한 뒤 자른다. 묶음 분류는 순수 함수(review/gates.ts)다.
  const all = await db.qaCandidate.findMany({ where, include: { asset: true }, orderBy: [{ confidence: "desc" }, { createdAt: "asc" }] });
  const tagged = all.map((c) => ({ c, batch: classifyCandidate(c) }));
  const counts = { all: tagged.length, bulk: 0, check: 0, hold: 0, reconfirm: reconfirmCount };
  for (const t of tagged) counts[t.batch]++;
  const filtered = batch === "all" || batch === "reconfirm" ? tagged : tagged.filter((t) => t.batch === batch);
  const total = filtered.length;
  const items = filtered.slice((page - 1) * PAGE, page * PAGE);

  const withSimilar = await Promise.all(
    items.map(async ({ c, batch: b }) => ({
      c,
      b,
      similar: await similarContents(c.question.replace(/^\[질문 복원 필요\]\s*/, "")).catch(() => []),
      maskedAnswer: applyMask(c.answer, (c.maskHints as MaskHint[] | null) ?? []),
    })),
  );

  const href = (b: TabKey, p = 1) => `?${new URLSearchParams({ ...(b !== "all" ? { batch: b } : {}), ...(sp.asset ? { asset: sp.asset } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">검수 큐 (Silver → Gold)</h1>
        <p className="text-sm text-muted-foreground">대기 {counts.all}건. 승인 조건: 마스킹 확인 체크, 시효 항목은 valid_from, 질문 문장 복원 (R1-5 · R2-16 · P2)</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm">
        {TABS.map((t) => (
          <Link key={t.key} href={href(t.key)} title={t.hint} className={`rounded px-2.5 py-1 ${batch === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>
            {t.label} <span className={`tabular-nums ${t.key === "reconfirm" && counts.reconfirm > 0 ? "rounded bg-destructive px-1 text-white" : ""}`}>{counts[t.key]}</span>
          </Link>
        ))}
        <span className={`ml-auto text-xs text-muted-foreground ${batch === "reconfirm" ? "hidden" : ""}`}>
          {page} / {Math.max(1, Math.ceil(total / PAGE))} 페이지
          {page > 1 && <Link className="ml-2 underline" href={href(batch, page - 1)}>이전</Link>}
          {page * PAGE < total && <Link className="ml-2 underline" href={href(batch, page + 1)}>다음</Link>}
        </span>
      </div>
      {dictEmpty && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          마스킹 사전이 비어 있습니다 — 고객사명 자동 탐지가 꺼져 있어 승인 게이트가 고객사명을 잡지 못합니다. <Link className="underline" href="/masking">마스킹 사전</Link>에서 먼저 등록하세요.
        </p>
      )}
      {TABS.find((t) => t.key === batch)?.hint && <p className="text-xs text-muted-foreground">{TABS.find((t) => t.key === batch)?.hint}</p>}
      {batch === "reconfirm" && (
        <div className="space-y-3">
          {groups.map((g) => <ReconfirmGroupCard key={g.changeId} g={g} />)}
          {groups.length === 0 && <p className="py-10 text-center text-muted-foreground">재확인 대기 중인 FAQ가 없습니다. 공식 문서가 바뀌면 여기에 모입니다 (자산 화면의 &quot;지금 확인&quot;).</p>}
        </div>
      )}
      {batch !== "reconfirm" && withSimilar.map(({ c, b, similar, maskedAnswer }) => (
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
            maskHints: (c.maskHints as MaskHint[] | null) ?? [],
            source: `${c.asset.filename} · p.${c.pageNo}`,
            docDate: c.asset.docDate ? c.asset.docDate.toISOString().slice(0, 10) : "",
            batch: b,
            articleType: c.articleType,
            audience: c.audience,
            appliesTo: c.appliesTo,
            meta: (c.meta as { qNums?: number[]; verdict?: string; draftBy?: string | null; reviewNote?: string | null; internalRefsRemoved?: string[]; auto?: { source: string; inquiryId: string; refs: { code: string | null; headingPath: string; url: string; docTitle: string }[] } } | null) ?? null,
          }}
          similar={similar.map((s) => ({ id: s.id, title: s.title, sim: Number(s.sim) }))}
        />
      ))}
      {batch !== "reconfirm" && items.length === 0 && <p className="py-10 text-center text-muted-foreground">이 묶음에는 대기 중인 후보가 없습니다.</p>}
    </div>
  );
}

export default definePage("/review", ROLES.operator, ReviewPageImpl);
