import { log } from "../log";
import { findMaskHints } from "../masking";
import { hasPlaceholder } from "../review/classify";
import { currentContext, db } from "../tenancy";

/**
 * 사내 FAQ (F5, S3-2): 고객사 관리자가 자기 테넌트의 확정 FAQ(Gold, scope=tenant)를 직접 게시한다.
 * 공용 FAQ(당사 검수)와 달리 검수 큐를 거치지 않는다 — 사람(관리자)이 쓰는 것 자체가 승인이고, DB 트리거 `guard_publish`가 사람 역할만 허용한다(P2).
 * 게이트는 가볍다: 길이·문구 복원·이메일/전화 금지. 고객사명 사전은 자기 회사 FAQ라 적용하지 않는다.
 * 출처는 "관리자 작성"으로 남는다(등급 B — 당사 검수가 아니라 고객사 담당자 검수).
 */
export const TENANT_FAQ_SOURCE = "사내 FAQ (관리자 작성)";
export const CATEGORIES = ["계약구조", "지원", "기능", "보안", "이관", "시트", "과금", "청구"] as const;

export type TenantFaqInput = { question: string; answer: string; category?: string | null; inquiryId?: string | null };
export type TenantFaqResult = { ok: true; contentId: string } | { ok: false; message: string };

/** 순수 게이트. 통과하면 null, 아니면 사람이 읽을 사유. */
export function checkTenantFaq(i: TenantFaqInput): string | null {
  const q = i.question.trim();
  const a = i.answer.trim();
  if (q.length < 5) return "질문은 5자 이상이어야 합니다.";
  if (q.length > 200) return "질문이 너무 깁니다(200자까지).";
  if (hasPlaceholder(q)) return "질문 문장을 먼저 복원하세요.";
  if (a.length < 10) return "답변은 10자 이상이어야 합니다.";
  if (a.length > 4000) return "답변이 너무 깁니다(4,000자까지).";
  if (i.category && !(CATEGORIES as readonly string[]).includes(i.category)) return "분류 값이 올바르지 않습니다.";
  const pii = findMaskHints(`${q}\n${a}`, []).filter((h) => h.type === "email" || h.type === "phone");
  if (pii.length) return `이메일·전화번호는 FAQ에 넣을 수 없습니다: ${pii.map((h) => h.value).join(", ")}`;
  return null;
}

/** 게시. 호출 컨텍스트의 테넌트에 쓴다(운영자처럼 테넌트가 없으면 거부). inquiryId가 있으면 그 질문을 "답변됨"으로 닫는다. */
export async function publishTenantFaq(i: TenantFaqInput, actor: string): Promise<TenantFaqResult> {
  const bad = checkTenantFaq(i);
  if (bad) return { ok: false, message: bad };
  const ctx = currentContext();
  if (!ctx.tenantId) return { ok: false, message: "사내 FAQ는 고객사 관리자 계정으로만 게시할 수 있습니다. 공용 FAQ는 검수 큐를 쓰세요." };
  const tenantId = ctx.tenantId;
  const now = new Date();
  const contentId = await db.$transaction(async (tx) => {
    const c = await tx.content.create({
      data: {
        tenantId,
        type: "faq",
        title: i.question.trim(),
        bodyMd: i.answer.trim(),
        status: "published",
        scope: "tenant",
        category: i.category || null,
        sourceRefs: [{ filename: TENANT_FAQ_SOURCE, pageNo: 0, kind: "tenant_admin" }],
        officialRefs: [],
        articleType: "faq",
        audience: "both",
        appliesTo: [],
        verifiedAt: now,
        publishedBy: actor,
        publishedAt: now,
        tags: [],
      },
      select: { id: true },
    });
    if (i.inquiryId) {
      // RLS 밖(다른 테넌트)의 질문이면 행이 보이지 않아 갱신이 실패한다 — 그대로 오류로 둔다
      await tx.inquiry.update({ where: { id: i.inquiryId }, data: { status: "answered", answerMd: i.answer.trim(), resolution: { action: "tenant_faq", targetId: c.id, at: now.toISOString() } } });
    }
    await tx.auditEvent.create({ data: { tenantId, action: "content.tenant_publish", targetType: "content", targetId: c.id, diff: { inquiryId: i.inquiryId ?? null, by: actor } } });
    return c.id;
  });
  log.info("tenant_faq.publish", { kind: i.inquiryId ? "from_inquiry" : "direct" });
  return { ok: true, contentId };
}
