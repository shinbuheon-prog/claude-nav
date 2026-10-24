import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { log, newRequestId, withLogContext } from "../log";
import { ctxSystem, runAs } from "../tenancy";
import { AuthRequiredError, ForbiddenError, requireSession, sessionToCtx } from "./index";
import type { SessionRole } from "./types";

export { ROLES } from "./types";

/**
 * 진입점 게이트 (ADR-004, 게이트 G1). 모든 Server Action과 페이지는 이 래퍼로만 만든다.
 * 래퍼가 ① 서버에서 세션·역할을 검사하고 ② 통과한 요청만 그 세션의 DB 컨텍스트(`runAs`) 안에서 실행한다.
 * 게이트 없는 진입점은 자동 테스트(tests/auth.test.ts)가 찾아 실패시킨다.
 */
export type EntryMeta = { name: string; roles: readonly SessionRole[]; public: boolean };
export const ACTION_REGISTRY = new Map<string, EntryMeta>();
export const PAGE_REGISTRY = new Map<string, EntryMeta>();

/** Server Action. 로그인 안 했으면 로그인 화면으로, 역할이 모자라면 `deny`가 만든 결과를 돌려준다. */
export function defineAction<A extends unknown[], R>(name: string, roles: readonly SessionRole[], fn: (...args: A) => Promise<R>, deny: (message: string) => R) {
  ACTION_REGISTRY.set(name, { name, roles, public: false });
  return (...args: A): Promise<R> =>
    withLogContext({ requestId: newRequestId() }, async () => {
      let ctx;
      try {
        ctx = sessionToCtx(await requireSession(roles));
      } catch (e) {
        if (e instanceof AuthRequiredError) redirect("/login");
        if (e instanceof ForbiddenError) {
          log.warn("auth.denied", { entry: name, kind: "action" });
          return deny(e.message);
        }
        throw e;
      }
      const t0 = Date.now();
      try {
        const r = await runAs(ctx, () => fn(...args));
        log.info("action", { entry: name, role: ctx.role, durationMs: Date.now() - t0 });
        return r;
      } catch (e) {
        // redirect()는 오류가 아니라 흐름 제어다
        if (!(e instanceof Error && /NEXT_REDIRECT/.test((e as { digest?: string }).digest ?? e.message))) log.error("action.error", { entry: name, role: ctx.role, errorName: e instanceof Error ? e.name : "Error", durationMs: Date.now() - t0 });
        throw e;
      }
    });
}

/** 로그인 전에도 열려 있어야 하는 Server Action(로그인·로그아웃뿐). 시스템 컨텍스트에서 실행된다. */
export function definePublicAction<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>) {
  ACTION_REGISTRY.set(name, { name, roles: [], public: true });
  return (...args: A): Promise<R> => runAs(ctxSystem(null, "auth"), () => fn(...args));
}

function Forbidden({ role }: { role?: SessionRole }) {
  const customer = role && role !== "cm_operator";
  return (
    <div className="space-y-2 py-16 text-center">
      <h1 className="text-xl font-semibold">접근 권한이 없습니다</h1>
      <p className="text-sm text-muted-foreground">이 화면은 운영자 전용입니다. 권한이 필요하면 담당자에게 문의하세요.</p>
      {customer && (
        <p className="text-sm">
          <a className="underline" href="/app">고객 화면으로 이동</a>
        </p>
      )}
    </div>
  );
}

/** 페이지. 로그인 안 했으면 로그인 화면으로, 역할이 모자라면 403 화면을 보인다. */
export function definePage<P>(name: string, roles: readonly SessionRole[], fn: (props: P) => Promise<ReactNode>) {
  PAGE_REGISTRY.set(name, { name, roles, public: false });
  return (props: P): Promise<ReactNode> =>
    withLogContext({ requestId: newRequestId() }, async () => {
      let ctx;
      try {
        ctx = sessionToCtx(await requireSession(roles));
      } catch (e) {
        if (e instanceof AuthRequiredError) redirect("/login");
        if (e instanceof ForbiddenError) {
          log.warn("auth.denied", { entry: name, kind: "page" });
          return <Forbidden role={e.role} />;
        }
        throw e;
      }
      return runAs(ctx, () => fn(props));
    });
}

/** 로그인 화면처럼 세션 없이 열려야 하는 페이지. 시스템 컨텍스트에서 실행된다. */
export function definePublicPage<P>(name: string, fn: (props: P) => Promise<ReactNode>) {
  PAGE_REGISTRY.set(name, { name, roles: [], public: true });
  return (props: P): Promise<ReactNode> => runAs(ctxSystem(null, "auth"), () => fn(props));
}
