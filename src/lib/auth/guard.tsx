import { redirect } from "next/navigation";
import type { ReactNode } from "react";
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
  return async (...args: A): Promise<R> => {
    let ctx;
    try {
      ctx = sessionToCtx(await requireSession(roles));
    } catch (e) {
      if (e instanceof AuthRequiredError) redirect("/login");
      if (e instanceof ForbiddenError) return deny(e.message);
      throw e;
    }
    return runAs(ctx, () => fn(...args));
  };
}

/** 로그인 전에도 열려 있어야 하는 Server Action(로그인·로그아웃뿐). 시스템 컨텍스트에서 실행된다. */
export function definePublicAction<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>) {
  ACTION_REGISTRY.set(name, { name, roles: [], public: true });
  return (...args: A): Promise<R> => runAs(ctxSystem(null, "auth"), () => fn(...args));
}

function Forbidden() {
  return (
    <div className="space-y-2 py-16 text-center">
      <h1 className="text-xl font-semibold">접근 권한이 없습니다</h1>
      <p className="text-sm text-muted-foreground">이 화면은 운영자 전용입니다. 권한이 필요하면 담당자에게 문의하세요.</p>
    </div>
  );
}

/** 페이지. 로그인 안 했으면 로그인 화면으로, 역할이 모자라면 403 화면을 보인다. */
export function definePage<P>(name: string, roles: readonly SessionRole[], fn: (props: P) => Promise<ReactNode>) {
  PAGE_REGISTRY.set(name, { name, roles, public: false });
  return async (props: P): Promise<ReactNode> => {
    let ctx;
    try {
      ctx = sessionToCtx(await requireSession(roles));
    } catch (e) {
      if (e instanceof AuthRequiredError) redirect("/login");
      if (e instanceof ForbiddenError) return <Forbidden />;
      throw e;
    }
    return runAs(ctx, () => fn(props));
  };
}

/** 로그인 화면처럼 세션 없이 열려야 하는 페이지. 시스템 컨텍스트에서 실행된다. */
export function definePublicPage<P>(name: string, fn: (props: P) => Promise<ReactNode>) {
  PAGE_REGISTRY.set(name, { name, roles: [], public: true });
  return (props: P): Promise<ReactNode> => runAs(ctxSystem(null, "auth"), () => fn(props));
}
