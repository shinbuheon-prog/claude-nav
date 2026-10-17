import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AuthProvider } from "./provider";
import { normalizeSession, type Session } from "./types";

/**
 * 로컬 개발용 인증 공급자 (ADR-004). **운영에서는 쓸 수 없다**(getProvider가 막는다).
 * 세션은 HMAC으로 서명한 쿠키라 값을 위조할 수 없다. 서명 비밀은 SESSION_SECRET, 없으면 개발용 파일(data/tmp, gitignore)에 한 번 만든다.
 */
export const DEV_SESSION_TTL_MS = 8 * 3600_000;
const SECRET_FILE = () => path.resolve(process.cwd(), "data/tmp/dev-session.secret");

function secret(): string {
  if (process.env.NODE_ENV === "production") throw new Error("운영에서는 dev 인증 공급자를 쓸 수 없습니다.");
  const env = process.env.SESSION_SECRET?.trim();
  if (env) return env;
  const f = SECRET_FILE();
  try {
    const v = fs.readFileSync(f, "utf8").trim();
    if (v) return v;
  } catch {
    /* 아래에서 만든다 */
  }
  const v = randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, v, { mode: 0o600 });
  return v;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (payload: string) => createHmac("sha256", secret()).update(payload).digest();

export function signDevSession(s: Session): string {
  const payload = b64(JSON.stringify({ u: s.userId, e: s.email, r: s.role, t: s.tenantId, x: s.expiresAt }));
  return `v1.${payload}.${b64(mac(payload))}`;
}

export const devProvider: AuthProvider = {
  name: "dev",
  async verify(token, now = Date.now()) {
    const [ver, payload, sig] = token.split(".");
    if (ver !== "v1" || !payload || !sig) return null;
    const expected = mac(payload);
    let given: Buffer;
    try {
      given = Buffer.from(sig, "base64url");
    } catch {
      return null;
    }
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let p: { u?: unknown; e?: unknown; r?: unknown; t?: unknown; x?: unknown };
    try {
      p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    const s = normalizeSession({ userId: p.u, email: p.e, role: p.r, tenantId: p.t, expiresAt: p.x, provider: "dev" });
    return s && s.expiresAt > now ? s : null;
  },
};
