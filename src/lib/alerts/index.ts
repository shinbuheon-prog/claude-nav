import { enqueue, sanitizeError } from "../jobs/queue";
import { log } from "../log";
import { db } from "../tenancy";
import { alertRecipients, getNotifier } from "./notifiers";

/**
 * 알림 발신함 (ADR-007). 만드는 쪽은 `createAlert`로 행만 넣고(같은 dedupe_key는 한 번), 전달은 `alerts.dispatch` 작업이 한다
 * — 요청 경로가 메일 장애로 느려지거나 실패하지 않는다. 호출하는 컨텍스트는 운영자·전역 시스템이어야 한다(분류 E).
 * 제목·본문에는 건수·종류·기간만 쓴다(질문 원문·이메일·키·고객사명 금지).
 */
export type NewAlert = { kind: string; severity: "P1" | "P3"; dedupeKey: string; tenantId?: string | null; subject: string; body: string };

export async function createAlert(a: NewAlert): Promise<{ created: boolean }> {
  const n = await db.$executeRaw`
    INSERT INTO alerts (id, kind, severity, dedupe_key, tenant_id, subject, body)
    VALUES (gen_random_uuid(), ${a.kind}, ${a.severity}, ${a.dedupeKey}, ${a.tenantId ?? null}::uuid, ${a.subject}, ${a.body})
    ON CONFLICT (dedupe_key) DO NOTHING`;
  if (n === 0) return { created: false };
  log.warn("alert.created", { kind: a.kind, severity: a.severity });
  await enqueue({ type: "alerts.dispatch", key: "alerts.dispatch", actor: "alerts" });
  return { created: true };
}

/** 보내지 않은 알림을 오래된 순으로 보낸다. 하나라도 실패하면 예외(작업이 재시도) — 보낸 것은 다시 보내지 않는다. */
export async function dispatchPending(): Promise<{ sent: number; failed: number }> {
  const pending = await db.alert.findMany({ where: { sentAt: null }, orderBy: { createdAt: "asc" }, take: 50 });
  if (!pending.length) return { sent: 0, failed: 0 };
  const notifier = getNotifier();
  const to = alertRecipients();
  let sent = 0;
  let failed = 0;
  for (const p of pending) {
    try {
      await notifier.send({ subject: p.subject, body: p.body, severity: p.severity as "P1" | "P3", kind: p.kind }, to);
      await db.alert.update({ where: { id: p.id }, data: { sentAt: new Date(), channel: notifier.name, attempts: { increment: 1 }, lastError: null } });
      sent++;
    } catch (e) {
      failed++;
      await db.alert.update({ where: { id: p.id }, data: { attempts: { increment: 1 }, lastError: sanitizeError(e) } });
    }
  }
  if (failed) throw new Error(`알림 ${failed}건을 보내지 못했습니다(보낸 것 ${sent}건).`);
  return { sent, failed };
}
