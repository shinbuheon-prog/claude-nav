"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getProvider, getSession } from "@/lib/auth";
import { DEV_SESSION_TTL_MS, signDevSession } from "@/lib/auth/dev";
import { definePublicAction } from "@/lib/auth/guard";
import { SESSION_COOKIE, SESSION_ROLES, type Session, type SessionRole } from "@/lib/auth/types";
import { db } from "@/lib/tenancy";

export type LoginResult = { ok: false; message: string } | null;

/**
 * 개발용 로그인(ADR-004). dev 인증 공급자일 때만 동작하며 운영에서는 getProvider가 막는다.
 * 역할·테넌트를 폼에서 고르는 것은 개발 편의이고, 이 값으로 만든 세션은 서명된 쿠키라 위조할 수 없다.
 */
export const devLoginAction = definePublicAction("devLoginAction", async (_: LoginResult, form: FormData): Promise<LoginResult> => {
  if (getProvider().name !== "dev") return { ok: false, message: "개발용 로그인은 사용할 수 없습니다." };
  const role = String(form.get("role") ?? "") as SessionRole;
  if (!SESSION_ROLES.includes(role)) return { ok: false, message: "역할을 고르세요." };
  let tenantId: string | null = null;
  if (role !== "cm_operator") {
    tenantId = String(form.get("tenantId") ?? "") || null;
    const t = tenantId ? await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }) : null;
    if (!t) return { ok: false, message: "테넌트를 고르세요." };
  }
  const session: Session = { userId: `dev-${role}${tenantId ? `-${tenantId.slice(0, 8)}` : ""}`, email: `${role}@dev.local`, role, tenantId, expiresAt: Date.now() + DEV_SESSION_TTL_MS, provider: "dev" };
  (await cookies()).set(SESSION_COOKIE, signDevSession(session), { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: Math.floor(DEV_SESSION_TTL_MS / 1000) });
  await db.auditEvent.create({ data: { tenantId, action: "auth.login", targetType: "session", targetId: session.userId, diff: { role, provider: "dev" } } });
  redirect(role === "cm_operator" ? "/" : "/app"); // 역할별 진입(S3-3): 운영자는 운영 콘솔, 고객은 고객 화면
});

export const logoutAction = definePublicAction("logoutAction", async (): Promise<void> => {
  const s = await getSession().catch(() => null);
  (await cookies()).delete(SESSION_COOKIE);
  if (s) await db.auditEvent.create({ data: { tenantId: s.tenantId, action: "auth.logout", targetType: "session", targetId: s.userId } });
  redirect("/login");
});
