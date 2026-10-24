import { ctxOperator, ctxTenant, type TenantCtx } from "../tenancy";
import { cognitoProvider } from "./cognito";
import { devProvider } from "./dev";
import type { AuthProvider } from "./provider";
import { SESSION_COOKIE, type Session, type SessionRole } from "./types";

export { ROLES, SESSION_COOKIE, type Session, type SessionRole } from "./types";

/** 세션이 없거나 만료·위조됨 → 로그인으로 보낸다. */
export class AuthRequiredError extends Error {
  constructor() {
    super("로그인이 필요합니다.");
    this.name = "AuthRequiredError";
  }
}
/** 로그인했지만 이 진입점에 필요한 역할이 없다. */
export class ForbiddenError extends Error {
  constructor(public role?: SessionRole) {
    super("이 작업을 할 권한이 없습니다.");
    this.name = "ForbiddenError";
  }
}

let cached: AuthProvider | null = null;

/**
 * 환경 변수로 공급자를 고른다. 운영(NODE_ENV=production)에서는 반드시 AUTH_PROVIDER=cognito여야 하고, dev는 거부한다.
 * (빌드 중 import만으로 오류가 나지 않도록 처음 쓸 때 검사한다.)
 */
export function getProvider(): AuthProvider {
  if (cached) return cached;
  const prod = process.env.NODE_ENV === "production";
  const name = process.env.AUTH_PROVIDER?.trim() || (prod ? undefined : "dev");
  if (name === "dev") {
    if (prod) throw new Error("운영에서는 dev 인증 공급자를 쓸 수 없습니다. AUTH_PROVIDER=cognito로 설정하세요.");
    return (cached = devProvider);
  }
  if (name === "cognito") {
    const region = process.env.AWS_REGION;
    const poolId = process.env.COGNITO_USER_POOL_ID;
    const clientId = process.env.COGNITO_CLIENT_ID;
    if (!region || !poolId || !clientId) throw new Error("Cognito 설정이 없습니다: AWS_REGION·COGNITO_USER_POOL_ID·COGNITO_CLIENT_ID");
    return (cached = cognitoProvider({ region, poolId, clientId }));
  }
  throw new Error("AUTH_PROVIDER가 설정되지 않았거나 알 수 없는 값입니다 (dev | cognito).");
}

/** 테스트 전용: 공급자·세션 해석을 바꾼다. 운영·개발 서버에서는 호출할 수 없다. */
let sessionOverride: (() => Promise<Session | null>) | null = null;
export function __setSessionResolver(fn: (() => Promise<Session | null>) | null) {
  if (!process.env.VITEST) throw new Error("__setSessionResolver는 테스트에서만 쓸 수 있습니다.");
  sessionOverride = fn;
}
export function __resetProviderCache() {
  cached = null;
}

/** 요청 쿠키의 토큰을 공급자로 검증해 세션을 돌려준다. 없거나 검증에 실패하면 null. */
export async function getSession(): Promise<Session | null> {
  if (sessionOverride) return sessionOverride();
  const { cookies } = await import("next/headers");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getProvider().verify(token);
}

/** 세션을 요구한다. 없으면 AuthRequiredError, 역할이 모자라면 ForbiddenError. */
export async function requireSession(roles: readonly SessionRole[]): Promise<Session> {
  const s = await getSession();
  if (!s) throw new AuthRequiredError();
  if (!roles.includes(s.role)) throw new ForbiddenError(s.role);
  return s;
}

/** 검증된 세션을 DB 컨텍스트로 바꾼다. 운영자는 테넌트에 묶이지 않고, 그 밖의 역할은 자기 테넌트로 한정된다. */
export function sessionToCtx(s: Session): TenantCtx {
  return s.role === "cm_operator" ? ctxOperator(null, s.email || s.userId) : ctxTenant(s.tenantId as string, s.role, s.email || s.userId);
}
