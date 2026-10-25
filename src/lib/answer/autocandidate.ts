import { findMaskHints } from "../masking";
import { loadEntities } from "../mask/entities";
import { log } from "../log";
import { suggestMeta } from "../review/meta";
import { ctxSystem, db, runAs } from "../tenancy";
import { findValidityHints } from "../validity";
import { kstDayStart } from "../jobs/queue";

/**
 * ADR-014 ④ (Q126): 공식 문서 발췌만 근거로 한 답(등급 D)을 Silver 후보로 자동 등록한다.
 *  - 자동 게시는 없다. 후보는 검수 큐에서 사람이 승인해야 Gold가 된다(P2). 승인되면 다음부터 직반환·A 등급.
 *  - 같은 정규화 질문(cacheKey)은 하루 한 번, 하루 상한 AUTO_CANDIDATE_DAILY_CAP(기본 20).
 *  - 후보는 공용(tenant_id NULL)으로 두어 운영자 검수 큐에 보인다. 질문 원문이 들어가므로 마스킹·시효 감지를 똑같이 건다.
 *  - 출처(문서 코드·헤딩·URL)는 meta.auto.refs에 남겨 승인 시 officialRefs 기본값이 된다.
 * 실패해도 답변 자체는 영향받지 않는다(호출부가 감싼다).
 */
export const AUTO_ASSET_NAME = "공식 문서 자동 후보(문의창구)";
export const AUTO_SOURCE = "official";
export const dailyCap = () => Number(process.env.AUTO_CANDIDATE_DAILY_CAP ?? 20);

export type AutoRef = { code: string | null; headingPath: string; url: string; docTitle: string };
export type AutoMeta = { source: typeof AUTO_SOURCE; inquiryId: string; cacheKey: string; tenantId: string | null; refs: AutoRef[]; registeredAt: string };
export type RegisterInput = { question: string; cacheKey: string; answer: string; inquiryId: string; tenantId: string | null; refs: AutoRef[] };
export type RegisterResult = { ok: true; candidateId: string } | { ok: false; skipped: "daily_cap" | "dup_today" | "no_refs" };

/** 순수 판정: 상한·중복 (단위 테스트 대상). */
export type SkipReason = Extract<RegisterResult, { ok: false }>["skipped"];
export function decideRegister(i: { todayCount: number; dupToday: boolean; refs: number; cap?: number }): SkipReason | null {
  if (i.refs === 0) return "no_refs";
  if (i.dupToday) return "dup_today";
  if (i.todayCount >= (i.cap ?? dailyCap())) return "daily_cap";
  return null;
}

async function ensureAsset() {
  const found = await db.asset.findFirst({ where: { kind: "official", filename: AUTO_ASSET_NAME, tenantId: null }, select: { id: true } });
  if (found) return found.id;
  return (await db.asset.create({ data: { s3Key: "", filename: AUTO_ASSET_NAME, kind: "official", uploadedBy: "system", status: "decomposed", docDate: new Date(), tenantId: null }, select: { id: true } })).id;
}

/** 등록. 호출 컨텍스트와 무관하게 전역 시스템 컨텍스트로 쓴다(공용 후보 행은 특권 역할만 쓸 수 있다). */
export async function registerOfficialCandidate(i: RegisterInput, now = new Date()): Promise<RegisterResult> {
  return runAs(ctxSystem(null, "auto-candidate"), async () => {
    const since = kstDayStart(now);
    const [todayCount, dup] = await Promise.all([
      db.qaCandidate.count({ where: { createdAt: { gte: since }, meta: { path: ["auto", "source"], equals: AUTO_SOURCE } } }),
      db.qaCandidate.count({ where: { createdAt: { gte: since }, meta: { path: ["auto", "cacheKey"], equals: i.cacheKey } } }),
    ]);
    const skipped = decideRegister({ todayCount, dupToday: dup > 0, refs: i.refs.length });
    if (skipped) {
      log.info("auto_candidate.skipped", { kind: skipped, count: todayCount });
      return { ok: false, skipped };
    }
    const assetId = await ensureAsset();
    const full = `${i.question}\n${i.answer}`;
    const validity = findValidityHints(full);
    const auto: AutoMeta = { source: AUTO_SOURCE, inquiryId: i.inquiryId, cacheKey: i.cacheKey, tenantId: i.tenantId, refs: i.refs, registeredAt: now.toISOString() };
    const cand = await db.qaCandidate.create({
      data: {
        assetId,
        tenantId: null,
        pageNo: 0,
        question: i.question,
        answer: i.answer,
        category: null,
        confidence: 0.5,
        needsValidityTag: validity.length > 0,
        validityHints: validity,
        maskHints: findMaskHints(full, await loadEntities()),
        ...suggestMeta(i.question, i.answer, null),
        meta: { draftBy: "claude", auto },
      },
      select: { id: true },
    });
    await db.auditEvent.create({ data: { action: "inquiry.auto_candidate", targetType: "qa_candidate", targetId: cand.id, diff: { inquiryId: i.inquiryId, refs: i.refs.map((r) => r.code).filter(Boolean), tenantId: i.tenantId } } });
    log.info("auto_candidate.registered", { count: todayCount + 1 });
    return { ok: true, candidateId: cand.id };
  });
}
