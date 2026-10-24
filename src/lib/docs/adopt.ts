import { enqueue } from "../jobs/queue";
import { db } from "../tenancy";

/**
 * 공식 문서 후보 채택 (ADR-014 ①, Q120). 발견된 후보(official_doc_candidates)를 운영자가 채택하면
 * official_docs 행(tier listed · watch true · 코드 S-###)이 되고, 그때부터 매일 수집·(②)청크 대상이다.
 * 자동 분류는 "Enterprise 관련일 가능성"을 제안만 하고, 채택은 사람이 한다(P2의 연장). 채택 전 문서는 답변에 쓰이지 않는다.
 */
export const SERIAL_PREFIX = "S-";

/** 제목·구역으로 Enterprise 관리자 관련 가능성을 제안한다. 순수 함수(단위 테스트 대상). 결정이 아니라 정렬·일괄 선택용 힌트다. */
const ADMIN_WORDS = [
  "enterprise", "team plan", "organization", "org ", "admin", "owner", "member", "seat", "invite", "role", "sso", "saml", "scim", "domain", "audit", "log",
  "retention", "data", "privacy", "security", "compliance", "billing", "invoice", "payment", "usage", "limit", "spend", "analytics", "api key", "workspace",
  "관리자", "조직", "시트", "초대", "역할", "감사", "보존", "결제", "청구", "사용량", "한도",
];
const EXCLUDE_WORDS = ["consumer", "free plan", "pro plan", "max plan", "mobile app", "ios", "android", "widget", "shortcut"];

export function classifyCandidate(c: { title: string; section: string }): { suggested: boolean; reason: string } {
  const t = `${c.title} ${c.section}`.toLowerCase();
  if (EXCLUDE_WORDS.some((w) => t.includes(w))) return { suggested: false, reason: "개인 플랜·앱 문서" };
  if (/team and enterprise|identity management/i.test(c.section)) return { suggested: true, reason: `구역: ${c.section}` };
  const hit = ADMIN_WORDS.find((w) => t.includes(w));
  if (hit) return { suggested: true, reason: `키워드: ${hit.trim()}` };
  return { suggested: false, reason: "관리자 키워드 없음" };
}

/** 다음 일련 코드. 기존 S-### 중 최댓값 + 1 (순수 함수). */
export function nextSerialCode(existing: string[], from = 1): string {
  const max = existing.reduce((m, c) => { const n = c.startsWith(SERIAL_PREFIX) ? Number(c.slice(SERIAL_PREFIX.length)) : NaN; return Number.isInteger(n) && n > m ? n : m; }, from - 1);
  return `${SERIAL_PREFIX}${String(max + 1).padStart(3, "0")}`;
}

export type AdoptResult = { adopted: { id: string; code: string; url: string }[]; skipped: { id: string; reason: string }[]; jobId: string | null };

/**
 * 후보를 채택한다. 같은 URL의 official_docs가 이미 있으면 후보만 adopted로 바꾼다(멱등). 운영자 컨텍스트에서만(분류 C 쓰기).
 * 채택 뒤 새 코드만 골라 `docs.check` 작업(only)을 등록해 바로 기준선을 수집한다.
 */
export async function adoptCandidates(ids: string[], actor: string): Promise<AdoptResult> {
  const res: AdoptResult = { adopted: [], skipped: [], jobId: null };
  if (!ids.length) return res;
  const cands = await db.officialDocCandidate.findMany({ where: { id: { in: ids } } });
  const codes = (await db.officialDoc.findMany({ where: { code: { startsWith: SERIAL_PREFIX } }, select: { code: true } })).map((d) => d.code!).filter(Boolean);
  for (const c of cands) {
    if (c.status === "adopted") { res.skipped.push({ id: c.id, reason: "이미 채택" }); continue; }
    const existing = await db.officialDoc.findUnique({ where: { url: c.url }, select: { code: true } });
    const code = existing?.code ?? nextSerialCode(codes);
    await db.$transaction(async (tx) => {
      if (!existing) await tx.officialDoc.create({ data: { url: c.url, title: c.title, code, tier: "listed", watch: true, relatedQ: [] } });
      await tx.officialDocCandidate.update({ where: { id: c.id }, data: { status: "adopted" } });
      await tx.auditEvent.create({ data: { action: "docs.candidate_adopt", targetType: "official_doc_candidate", targetId: c.id, diff: { code, section: c.section, by: actor, existed: !!existing } } });
    });
    if (!existing) { codes.push(code); res.adopted.push({ id: c.id, code, url: c.url }); } else res.skipped.push({ id: c.id, reason: `이미 등록된 문서 ${code}` });
  }
  if (res.adopted.length) {
    const job = await enqueue({ type: "docs.check", payload: { only: res.adopted.map((a) => a.code), force: true }, key: `docs.check:adopt:${Date.now()}`, actor });
    res.jobId = job.id;
  }
  return res;
}

/** 채택 화면용: 새 후보 전부(제안 우선, 최근 발견 순)와 제안 수. */
export async function listCandidatesForAdoption(limit = 200) {
  const rows = await db.officialDocCandidate.findMany({ where: { status: "new" }, orderBy: { discoveredAt: "desc" }, take: limit });
  const withHint = rows.map((r) => ({ ...r, hint: classifyCandidate(r) }));
  withHint.sort((a, b) => Number(b.hint.suggested) - Number(a.hint.suggested));
  return { rows: withHint, suggested: withHint.filter((r) => r.hint.suggested).length, total: await db.officialDocCandidate.count({ where: { status: "new" } }) };
}
