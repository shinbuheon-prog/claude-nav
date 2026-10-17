import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db";
import { AnalyticsClient, ApiError, AuthError, type AnalyticsFetch } from "./client";
import { addDays, utcDay } from "./calc";

/**
 * Analytics API 키 보관 (F3-68). v0는 환경 변수 → 로컬 비밀 파일 순서로 읽고, DB에는 마지막 4자리와 상태만 둔다.
 * v1에서는 Secrets Manager로 옮긴다(analytics_keys.secret_arn). 키는 화면에 다시 보여 주지 않는다.
 */

const dir = () => path.resolve(process.cwd(), "data/secrets");
export const keyFilePath = (tenantId: string) => path.join(dir(), `analytics_${tenantId}.key`);
export const keyEnvName = (tenantId: string) => `ANALYTICS_KEY_${tenantId.replace(/-/g, "").toUpperCase()}`;

export function loadKey(tenantId: string): string | null {
  const env = process.env[keyEnvName(tenantId)];
  if (env?.trim()) return env.trim();
  try {
    const v = fs.readFileSync(keyFilePath(tenantId), "utf8").trim();
    return v || null;
  } catch {
    return null;
  }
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
 * 400(아직 없는 날짜 등)은 인증은 통과한 것으로 본다. 실패한 키는 파일에 남기지 않는다.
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
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(keyFilePath(tenantId), key, { mode: 0o600 });
  const last4 = key.slice(-4);
  const data = { secretArn: `file:data/secrets/analytics_${tenantId}.key`, last4, status: "active", failCount: 0, lastError: null, revokedAt: null };
  await prisma.analyticsKey.upsert({ where: { tenantId }, update: data, create: { tenantId, ...data } });
  await prisma.auditEvent.create({ data: { tenantId, action: "analytics.key_register", targetType: "analytics_key", targetId: tenantId, diff: { last4 } } });
  return { ok: true, last4 };
}

export async function revokeKey(tenantId: string) {
  fs.rmSync(keyFilePath(tenantId), { force: true });
  await prisma.analyticsKey.updateMany({ where: { tenantId }, data: { status: "revoked", revokedAt: new Date() } });
  await prisma.auditEvent.create({ data: { tenantId, action: "analytics.key_revoke", targetType: "analytics_key", targetId: tenantId } });
}
