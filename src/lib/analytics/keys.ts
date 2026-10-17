import { getSecrets } from "../secrets";
import { db } from "../tenancy";
import { AnalyticsClient, ApiError, AuthError, type AnalyticsFetch } from "./client";
import { addDays, utcDay } from "./calc";

/**
 * Analytics API 키 보관 (F3-68, ADR-008). 키는 비밀 저장소(`secrets/`: 개발은 파일, 운영은 Secrets Manager)에 테넌트별 비밀 `analytics/<테넌트 id>`로 두고,
 * DB에는 비밀 참조(`secret_arn`)·마지막 4자리·상태만 둔다. 키는 화면·로그·감사 기록에 다시 보여 주지 않는다.
 */
export const analyticsSecretName = (tenantId: string) => `analytics/${tenantId}`;

export async function loadKey(tenantId: string): Promise<string | null> {
  return getSecrets().get(analyticsSecretName(tenantId));
}

/** 형식만 거른다. 공개된 키 형식이 없어 접두사는 검사하지 않는다(추정 금지). */
export function validateKeyShape(raw: string): string | null {
  const k = raw.trim();
  if (k.length < 16) return "키가 너무 짧습니다. 복사한 전체 값을 붙여 넣으세요.";
  if (/\s/.test(k)) return "키에 공백이나 줄바꿈이 섞여 있습니다.";
  return null;
}

/**
 * 키를 검증한 뒤에만 저장한다. 검증은 요약 엔드포인트 호출 1회: 401·403이면 거부,
 * 400(아직 없는 날짜 등)은 인증은 통과한 것으로 본다. 실패한 키는 저장하지 않는다.
 */
export async function registerKey(tenantId: string, raw: string, opts: { fetchImpl?: AnalyticsFetch; now?: Date } = {}): Promise<{ ok: true; last4: string } | { ok: false; message: string }> {
  const bad = validateKeyShape(raw);
  if (bad) return { ok: false, message: bad };
  const key = raw.trim();
  const now = opts.now ?? new Date();
  const client = new AnalyticsClient({ apiKey: key, fetchImpl: opts.fetchImpl, maxRpm: 0, maxRetries: 0 });
  try {
    await client.get("/summaries", { starting_date: utcDay(addDays(now, -3)) });
  } catch (e) {
    if (e instanceof AuthError) return { ok: false, message: `키가 거부되었습니다(HTTP ${e.status}). read:analytics 권한의 Analytics API 키인지, 조직에서 API 접근이 켜져 있는지 확인하세요.` };
    if (!(e instanceof ApiError && e.status === 400)) return { ok: false, message: `키를 확인하지 못했습니다: ${e instanceof Error ? e.message : String(e)}` };
  }
  await getSecrets().put(analyticsSecretName(tenantId), key);
  const last4 = key.slice(-4);
  const data = { secretArn: `secret:${analyticsSecretName(tenantId)}`, last4, status: "active", failCount: 0, lastError: null, revokedAt: null };
  await db.analyticsKey.upsert({ where: { tenantId }, update: data, create: { tenantId, ...data } });
  await db.auditEvent.create({ data: { tenantId, action: "analytics.key_register", targetType: "analytics_key", targetId: tenantId, diff: { last4 } } });
  return { ok: true, last4 };
}

export async function revokeKey(tenantId: string) {
  await getSecrets().delete(analyticsSecretName(tenantId));
  await db.analyticsKey.updateMany({ where: { tenantId }, data: { status: "revoked", revokedAt: new Date() } });
  await db.auditEvent.create({ data: { tenantId, action: "analytics.key_revoke", targetType: "analytics_key", targetId: tenantId } });
}
