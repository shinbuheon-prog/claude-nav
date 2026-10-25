import { findMaskHints } from "../masking";
import { loadEntities } from "../mask/entities";
import { tokenize } from "../ask/normalize";
import { db, currentContext } from "../tenancy";

/**
 * F11 고객사 운영 컨텍스트 (ADR-015, Q132·Q137~Q141): 결정·용어·담당자·규칙.
 *  - Gold FAQ와 달리 검색 "후보"가 아니라 답변 생성의 전제(사내 컨텍스트 블록)이며, 용어는 검색 토큰 확장 사전이다.
 *  - 관리자(tenant_admin)가 쓰고, 개정은 덮어쓰지 않고 새 행 + supersede. 근거(source_refs)는 필수.
 *  - 게이트는 사내 FAQ와 같다: 길이, 이메일·전화 차단, 마스킹 사전. 담당자 레코드에 개인 연락처를 받지 않는다.
 *  - RLS 분류 B: 임직원도 자기 테넌트 행은 읽는다(답변 주입·규칙 카드), 쓰기는 역할 게이트(액션)가 관리자로 제한한다.
 */
export const CONTEXT_KINDS = ["glossary", "rule", "decision", "member"] as const;
export type ContextKind = (typeof CONTEXT_KINDS)[number];
export const KIND_LABEL: Record<ContextKind, string> = { glossary: "용어", rule: "규칙", decision: "결정", member: "담당자" };

export type SourceRef = { kind: "url" | "meeting" | "inquiry" | "admin_note"; value: string; date?: string };
export type ContextInput = { kind: ContextKind; title: string; body: string; synonyms?: string[]; english?: string[]; sourceRefs?: SourceRef[]; effectiveFrom?: string | null; supersedes?: string | null };

export const MAX_INJECT = Number(process.env.CONTEXT_INJECT_N ?? 5);
export const MAX_INJECT_CHARS = Number(process.env.CONTEXT_INJECT_CHARS ?? 1500);

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(\+?\d{1,3}[-\s]?)?0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}/;

/** 순수 게이트. 통과하면 null, 아니면 사유. */
export function checkContextInput(i: ContextInput, maskEntities: readonly string[] = []): string | null {
  if (!CONTEXT_KINDS.includes(i.kind)) return "종류는 용어·규칙·결정·담당자 중 하나입니다.";
  const title = i.title.trim(), body = i.body.trim();
  if (title.length < 2 || title.length > 120) return "제목은 2~120자입니다.";
  if (body.length < 5 || body.length > 2000) return "내용은 5~2,000자입니다.";
  const full = `${title}\n${body}\n${(i.synonyms ?? []).join(" ")}`;
  if (EMAIL.test(full)) return "이메일 주소는 넣을 수 없습니다(개인정보).";
  if (PHONE.test(full)) return "전화번호는 넣을 수 없습니다(개인정보).";
  if (i.kind === "member" && /(이메일|email|전화|phone|mobile|휴대)/i.test(body)) return "담당자 레코드에는 역할·부서·사내 연락 경로(채널명)만 적습니다. 개인 연락처는 넣지 않습니다.";
  const hints = findMaskHints(full, maskEntities);
  if (hints.length) return `마스킹 대상 표현이 있습니다: ${hints.map((h) => h.type).join(", ")}. 일반 표현으로 바꿔 주세요.`;
  if (i.kind === "glossary" && (i.english ?? []).some((e) => !/^[a-z][a-z0-9 -]*$/i.test(e))) return "영문 검색어는 영문자·숫자·공백·하이픈만 가능합니다.";
  if (i.kind !== "glossary" && !(i.sourceRefs ?? []).length) return "근거(링크·회의 일자·문의 id 또는 '관리자 기록')를 하나 이상 적어 주세요.";
  return null;
}

export type ContextRecord = { id: string; kind: ContextKind; title: string; bodyMd: string; synonyms: string[]; english: string[]; status: string; supersedes: string | null; sourceRefs: SourceRef[]; effectiveFrom: string | null; createdBy: string; createdAt: Date };

const toRecord = (r: { id: string; kind: string; title: string; bodyMd: string; synonyms: string[]; english: string[]; status: string; supersedes: string | null; sourceRefs: unknown; effectiveFrom: Date | null; createdBy: string; createdAt: Date }): ContextRecord => ({
  id: r.id, kind: r.kind as ContextKind, title: r.title, bodyMd: r.bodyMd, synonyms: r.synonyms, english: r.english, status: r.status, supersedes: r.supersedes,
  sourceRefs: (Array.isArray(r.sourceRefs) ? r.sourceRefs : []) as SourceRef[], effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().slice(0, 10) : null, createdBy: r.createdBy, createdAt: r.createdAt,
});

/** 작성(또는 개정: supersedes가 있으면 이전 행을 superseded로). 호출 컨텍스트의 테넌트에 쓴다. */
export async function createContextRecord(i: ContextInput, actor: string): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const ctx = currentContext();
  if (!ctx.tenantId) return { ok: false, message: "테넌트 컨텍스트가 없습니다(운영자는 테넌트를 골라야 합니다)." };
  const reason = checkContextInput(i, await loadEntities());
  if (reason) return { ok: false, message: reason };
  const norm = (xs?: string[]) => [...new Set((xs ?? []).map((s) => s.trim()).filter(Boolean))];
  const id = await db.$transaction(async (tx) => {
    if (i.supersedes) {
      const prev = await tx.tenantContextRecord.findUnique({ where: { id: i.supersedes } });
      if (!prev || prev.tenantId !== ctx.tenantId) throw new Error("개정 대상 레코드를 찾을 수 없습니다.");
      await tx.tenantContextRecord.update({ where: { id: i.supersedes }, data: { status: "superseded" } });
    }
    const row = await tx.tenantContextRecord.create({
      data: {
        tenantId: ctx.tenantId!, kind: i.kind, title: i.title.trim(), bodyMd: i.body.trim(), synonyms: norm(i.synonyms), english: norm(i.english).map((e) => e.toLowerCase()),
        sourceRefs: i.sourceRefs ?? [], effectiveFrom: i.effectiveFrom ? new Date(i.effectiveFrom) : null, supersedes: i.supersedes ?? null, createdBy: actor,
      },
      select: { id: true },
    });
    await tx.auditEvent.create({ data: { action: "context.create", targetType: "tenant_context_record", targetId: row.id, diff: { kind: i.kind, supersedes: i.supersedes ?? null, by: actor } } });
    return row.id;
  });
  return { ok: true, id };
}

/** 폐기(규칙이 사라진 경우). 이력은 남는다. */
export async function retireContextRecord(id: string, actor: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.tenantContextRecord.update({ where: { id }, data: { status: "retired" } });
    await tx.auditEvent.create({ data: { action: "context.retire", targetType: "tenant_context_record", targetId: id, diff: { by: actor } } });
  });
}

export async function listContextRecords(opts: { kind?: ContextKind; includeInactive?: boolean } = {}): Promise<ContextRecord[]> {
  const rows = await db.tenantContextRecord.findMany({
    where: { ...(opts.kind ? { kind: opts.kind } : {}), ...(opts.includeInactive ? {} : { status: "active" }) },
    orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
  });
  return rows.map(toRecord);
}

/** Q140: 이 테넌트의 용어 사전에서 질문에 걸리는 synonyms·english를 검색 토큰으로. 순수 매칭 부분은 matchGlossary. */
export function matchGlossary(question: string, terms: { title: string; synonyms: string[]; english: string[] }[]): string[] {
  const q = question.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const out = new Set<string>();
  for (const t of terms) {
    const keys = [t.title, ...t.synonyms].map((k) => k.normalize("NFKC").toLowerCase().replace(/\s+/g, "")).filter(Boolean);
    if (keys.some((k) => q.includes(k))) {
      for (const s of [...t.synonyms, ...t.english]) if (s.trim()) out.add(s.trim().toLowerCase());
      out.add(t.title.trim().toLowerCase());
    }
  }
  return [...out];
}

export async function tenantGlossaryTokens(question: string): Promise<string[]> {
  if (!currentContext().tenantId) return [];
  const terms = await db.tenantContextRecord.findMany({ where: { kind: "glossary", status: "active" }, select: { title: true, synonyms: true, english: true } });
  return matchGlossary(question, terms);
}

/** Q139: 질문과 토큰이 겹치는 상위 N건(≤MAX_INJECT_CHARS)을 고른다. 규칙·결정·용어 순으로 가중. 순수 함수 부분은 rankContext. */
export function rankContext(question: string, records: ContextRecord[], max = MAX_INJECT, maxChars = MAX_INJECT_CHARS): ContextRecord[] {
  const toks = tokenize(question).map((t) => t.toLowerCase());
  const KIND_W: Record<ContextKind, number> = { rule: 1.2, decision: 1.0, glossary: 0.9, member: 0.6 };
  const scored = records
    .map((r) => {
      const hay = `${r.title} ${r.bodyMd} ${r.synonyms.join(" ")} ${r.english.join(" ")}`.toLowerCase();
      const hits = toks.filter((t) => hay.includes(t)).length;
      const titleHit = toks.some((t) => r.title.toLowerCase().includes(t)) ? 1 : 0;
      return { r, score: (hits + titleHit) * KIND_W[r.kind] };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const out: ContextRecord[] = [];
  let chars = 0;
  for (const x of scored) {
    const len = x.r.title.length + x.r.bodyMd.length;
    if (out.length >= max || chars + len > maxChars) break;
    out.push(x.r); chars += len;
  }
  return out;
}

export async function relevantContext(question: string): Promise<ContextRecord[]> {
  if (!currentContext().tenantId) return [];
  const rows = await db.tenantContextRecord.findMany({ where: { status: "active" } });
  return rankContext(question, rows.map(toRecord));
}

/** 생성 프롬프트에 넣는 블록 문자열 (순수). */
export function renderContextBlock(records: ContextRecord[]): string {
  if (!records.length) return "";
  return "사내 컨텍스트(이 고객사의 운영 규칙·용어·결정 — 후보와 다르면 이것을 우선하되, 사실·수치는 후보에서만 가져온다):\n" + records.map((r) => `- [${KIND_LABEL[r.kind]}] ${r.title}: ${r.bodyMd}`).join("\n");
}
