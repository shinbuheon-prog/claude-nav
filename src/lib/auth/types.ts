/**
 * 인증 타입과 세션 검증 규칙 (ADR-004, AUTH.md). 역할·테넌트는 **서버가 검증한 토큰에서만** 얻는다.
 * 클라이언트가 보낸 값(폼 필드·쿼리)으로 역할이나 테넌트를 정하지 않는다.
 */

export type SessionRole = "member" | "tenant_admin" | "cm_operator";
export const SESSION_ROLES: readonly SessionRole[] = ["member", "tenant_admin", "cm_operator"];

export type Session = {
  userId: string;
  email: string;
  role: SessionRole;
  /** cm_operator는 항상 null(운영자는 테넌트에 묶이지 않는다). 그 밖의 역할은 필수 */
  tenantId: string | null;
  /** 만료 시각(epoch ms) */
  expiresAt: number;
  provider: "dev" | "cognito";
};

export const SESSION_COOKIE = "nav_session";

/** 진입점이 요구하는 역할 묶음. 이름만 봐도 의도가 보이게 한다. */
export const ROLES = {
  /** 운영자 전용 (v0 운영자 콘솔의 대부분) */
  operator: ["cm_operator"],
  /** 고객사 관리자 이상 */
  admin: ["tenant_admin", "cm_operator"],
  /** 로그인한 누구나 */
  any: ["member", "tenant_admin", "cm_operator"],
} as const satisfies Record<string, readonly SessionRole[]>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * 공급자가 읽어 낸 값을 세션으로 정규화·검증한다. 알 수 없는 역할, 테넌트 없는 테넌트 역할, 형식이 틀린 테넌트 id는 거부(null).
 * 운영자의 테넌트 값은 무시하고 null로 고정한다.
 */
export function normalizeSession(input: { userId?: unknown; email?: unknown; role?: unknown; tenantId?: unknown; expiresAt?: unknown; provider: Session["provider"] }): Session | null {
  const { userId, email, role, tenantId, expiresAt } = input;
  if (typeof userId !== "string" || !userId) return null;
  if (typeof role !== "string" || !(SESSION_ROLES as readonly string[]).includes(role)) return null;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return null;
  let tenant: string | null = null;
  if (role !== "cm_operator") {
    if (typeof tenantId !== "string" || !UUID.test(tenantId)) return null;
    tenant = tenantId.toLowerCase();
  }
  return { userId, email: typeof email === "string" ? email : "", role: role as SessionRole, tenantId: tenant, expiresAt, provider: input.provider };
}
