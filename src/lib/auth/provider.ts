import type { Session } from "./types";

/** 인증 공급자 어댑터 (ADR-004). 쿠키에 담긴 토큰을 검증해 세션을 돌려준다. 검증에 실패하면 이유를 밝히지 않고 null. */
export interface AuthProvider {
  readonly name: Session["provider"];
  verify(token: string, now?: number): Promise<Session | null>;
}
