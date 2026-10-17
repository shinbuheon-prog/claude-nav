import { db } from "../tenancy";
import { OPERATOR } from "../operator";
import { findMaskHints } from "../masking";
import { loadEntities } from "../mask/entities";
import { findValidityHints } from "../validity";
import { suggestMeta } from "../review/meta";

/** 미해결 질문(F1·F5) 운영자 액션과 사람 판정. 승인 파이프라인(review)과 같은 후보 테이블을 쓰지만 진입 경로가 다르다. */

const OPERATOR_ASSET_NAME = "운영자 답변(미해결 질문)";

/** F1-34 ①: 미해결 질문에 운영자가 쓴 답을 Silver 후보로 보낸다. 출처는 "운영자 답변" 가상 자산. */
export async function inquiryToCandidate(inquiryId: string, answer: string, category: string) {
  const inq = await db.inquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  let asset = await db.asset.findFirst({ where: { kind: "operator", filename: OPERATOR_ASSET_NAME } });
  if (!asset) {
    asset = await db.asset.create({ data: { s3Key: "", filename: OPERATOR_ASSET_NAME, kind: "operator", uploadedBy: OPERATOR, status: "decomposed", docDate: new Date() } });
  }
  const full = `${inq.question}\n${answer}`;
  const validity = findValidityHints(full);
  const cand = await db.qaCandidate.create({
    data: {
      assetId: asset.id,
      pageNo: 0,
      question: inq.question,
      answer,
      category,
      confidence: 0.7,
      needsValidityTag: validity.length > 0,
      validityHints: validity,
      maskHints: findMaskHints(full, await loadEntities()),
      ...suggestMeta(inq.question, answer, category),
    },
  });
  await db.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", resolution: { action: "to_candidate", targetId: cand.id, at: new Date().toISOString() } } });
  await db.auditEvent.create({ data: { action: "inquiry.to_candidate", targetType: "qa_candidate", targetId: cand.id, diff: { inquiryId } } });
  return cand.id;
}

/** F1-34 ②: 기존 FAQ에 연결. 질문 문장을 tags에 동의어로 보강한다. */
export async function inquiryLinkExisting(inquiryId: string, contentId: string) {
  const inq = await db.inquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  const c = await db.content.findUniqueOrThrow({ where: { id: contentId } });
  const alias = inq.question.trim().slice(0, 120);
  await db.$transaction(async (tx) => {
    await tx.content.update({ where: { id: contentId }, data: { tags: [...new Set([...c.tags, alias])] } });
    await tx.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", answerMd: c.bodyMd, resolution: { action: "link_existing", targetId: contentId, at: new Date().toISOString() } } });
    await tx.auditEvent.create({ data: { action: "inquiry.link_existing", targetType: "content", targetId: contentId, diff: { inquiryId } } });
  });
}

/** F1-34 ③: 폐기 */
export async function inquiryDiscard(inquiryId: string, note: string) {
  await db.inquiry.update({ where: { id: inquiryId }, data: { status: "answered", resolution: { action: "discard", note, at: new Date().toISOString() } } });
  await db.auditEvent.create({ data: { action: "inquiry.discard", targetType: "inquiry", targetId: inquiryId, diff: { note } } });
}

/** F1-35: 사람 판정. 번복 이력은 audit_events에 남는다. */
export async function setVerdict(inquiryId: string, verdict: "correct" | "incorrect" | "hold", note: string) {
  const before = await db.inquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { verdict: true } });
  await db.inquiry.update({ where: { id: inquiryId }, data: { verdict, verdictNote: note || null } });
  await db.auditEvent.create({ data: { action: "inquiry.verdict", targetType: "inquiry", targetId: inquiryId, diff: { from: before.verdict, to: verdict, by: OPERATOR } } });
}
