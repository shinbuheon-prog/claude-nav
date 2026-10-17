import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { AuthProvider } from "./provider";
import { normalizeSession } from "./types";

/**
 * Cognito 인증 공급자 — **토큰 검증만** 구현했다(ADR-004).
 * 쿠키에 담긴 Cognito ID 토큰의 서명(JWKS)·발급자·대상(앱 클라이언트)·만료·토큰 종류를 검증하고,
 * 사용자 지정 클레임 `custom:role`·`custom:tenant_id`를 세션으로 옮긴다.
 *
 * 미구현·미검증(Cognito 풀이 생기면, DN-3): 로그인 흐름(비밀번호·MFA 챌린지·토큰 발급·갱신), 초대 메일.
 * 서명 검증과 클레임 규칙은 로컬에서 만든 키쌍으로 테스트했다(tests/auth.test.ts). 실제 풀의 토큰 모양은 첫 연동 때 재확인한다.
 * 리전은 코드에 박지 않고 `AWS_REGION`에서 받는다.
 */
export type CognitoOptions = { region: string; poolId: string; clientId: string; keys?: JWTVerifyGetKey };

export function cognitoIssuer(region: string, poolId: string) {
  return `https://cognito-idp.${region}.amazonaws.com/${poolId}`;
}

export function cognitoProvider(o: CognitoOptions): AuthProvider {
  const issuer = cognitoIssuer(o.region, o.poolId);
  const keys = o.keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  return {
    name: "cognito",
    async verify(token, now = Date.now()) {
      try {
        const { payload } = await jwtVerify(token, keys, { issuer, audience: o.clientId, algorithms: ["RS256"], currentDate: new Date(now) });
        if (payload.token_use !== "id") return null; // 액세스 토큰으로는 세션을 만들지 않는다
        return normalizeSession({
          userId: payload.sub,
          email: payload.email,
          role: payload["custom:role"],
          tenantId: payload["custom:tenant_id"],
          expiresAt: typeof payload.exp === "number" ? payload.exp * 1000 : undefined,
          provider: "cognito",
        });
      } catch {
        return null;
      }
    },
  };
}
