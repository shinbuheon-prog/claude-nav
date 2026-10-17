import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma, PrismaClient } from "@prisma/client";
import { OPERATOR } from "../operator";
import { rawPrisma } from "./raw";

/**
 * 테넌트 컨텍스트 (ADR-005, B1).
 *
 * 모든 DB 접근은 컨텍스트(역할·테넌트) 안에서만 일어난다. `runAs(ctx, fn)`이 컨텍스트를 열고,
 * `db.model.op()` 한 번 한 번이 `SET LOCAL app.tenant_id/app.role`이 걸린 트랜잭션에서 실행된다.
 * 여러 질의를 하나로 묶으려면 `db.$transaction(async (tx) => …)` — 트랜잭션이 열릴 때 한 번만 세션 변수를 건다.
 * 컨텍스트 없이 `db`를 쓰면 **오류로 실패한다**(조용히 빈 결과를 돌려주지 않는다).
 */

export type TenantRole = "member" | "tenant_admin" | "cm_operator" | "system";
export type TenantCtx = { role: TenantRole; tenantId: string | null; actor: string };

/** 운영자(사람). 서버가 로그인 세션에서 확인한 뒤에만 만든다(B2). tenantId는 "이 테넌트를 보는 중"일 때만. */
export const ctxOperator = (tenantId: string | null = null, actor: string = OPERATOR): TenantCtx => ({ role: "cm_operator", tenantId, actor });
/** 백그라운드 작업. tenantId가 없으면 전 테넌트 대상 배치(공식 문서 확인 등), 있으면 그 테넌트로 한정. */
export const ctxSystem = (tenantId: string | null = null, actor = "system"): TenantCtx => ({ role: "system", tenantId, actor });
export const ctxTenant = (tenantId: string, role: "member" | "tenant_admin" = "member", actor = "user"): TenantCtx => ({ role, tenantId, actor });

export type TxClient = Prisma.TransactionClient;
export type Db = Omit<PrismaClient, "$transaction" | "$connect" | "$disconnect" | "$on" | "$use" | "$extends"> & {
  $transaction<T>(fn: (tx: TxClient) => Promise<T>, opts?: { timeout?: number; maxWait?: number }): Promise<T>;
};

type Store = { ctx: TenantCtx; tx?: TxClient };
const als = new AsyncLocalStorage<Store>();
let testDefault: TenantCtx | null = null;

/** 테스트 전용: 컨텍스트가 없는 호출에 기본 컨텍스트를 준다. 운영·개발 서버에서는 호출할 수 없다. */
export function __setTestContext(ctx: TenantCtx | null) {
  if (!process.env.VITEST) throw new Error("__setTestContext는 테스트에서만 쓸 수 있습니다.");
  testDefault = ctx;
}

function store(): Store {
  const s = als.getStore() ?? (testDefault ? { ctx: testDefault } : undefined);
  if (!s) throw new Error("테넌트 컨텍스트가 없습니다. runAs(ctx, …) 안에서 DB에 접근하세요 (ADR-005).");
  return s;
}

export function currentContext(): TenantCtx {
  return store().ctx;
}

/** 컨텍스트를 열고 fn을 실행한다. 중첩하면 안쪽 컨텍스트가 이긴다(열려 있던 트랜잭션은 이어 쓰지 않는다). */
export function runAs<T>(ctx: TenantCtx, fn: () => Promise<T>): Promise<T> {
  return als.run({ ctx }, fn);
}

const setConfig = (c: PrismaClient | TxClient, ctx: TenantCtx) =>
  c.$queryRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId ?? ""}, true), set_config('app.role', ${ctx.role}, true)`;

/** 질의 하나를 세션 변수가 걸린 짧은 트랜잭션으로 실행한다. */
async function scopedOp<T>(ctx: TenantCtx, make: (c: PrismaClient) => PromiseLike<T>): Promise<T> {
  const [, res] = await rawPrisma.$transaction([setConfig(rawPrisma, ctx), make(rawPrisma) as unknown as Prisma.PrismaPromise<T>]);
  return res as T;
}

async function inTx<T>(fn: (tx: TxClient) => Promise<T>, opts?: { timeout?: number; maxWait?: number }): Promise<T> {
  const s = store();
  if (s.tx) return fn(s.tx); // 이미 트랜잭션 안이면 이어 쓴다
  return rawPrisma.$transaction(
    async (tx) => {
      await setConfig(tx, s.ctx);
      return als.run({ ctx: s.ctx, tx }, () => fn(tx));
    },
    { timeout: opts?.timeout ?? 15_000, maxWait: opts?.maxWait ?? 5_000 },
  );
}

const RAW_METHODS = new Set(["$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe"]);

function modelProxy(model: string) {
  return new Proxy(
    {},
    {
      get: (_t, op) => {
        if (typeof op !== "string") return undefined;
        return (args?: unknown) => {
          const s = store();
          if (s.tx) return (s.tx as never as Record<string, Record<string, (a: unknown) => unknown>>)[model][op](args);
          return scopedOp(s.ctx, (c) => (c as never as Record<string, Record<string, (a: unknown) => PromiseLike<unknown>>>)[model][op](args));
        };
      },
    },
  );
}

/** 컨텍스트 안에서만 동작하는 DB 접근점. `prisma.*` 대신 쓴다. */
export const db = new Proxy(
  {},
  {
    get: (_t, prop) => {
      if (typeof prop !== "string") return undefined;
      if (prop === "$transaction") return inTx;
      if (RAW_METHODS.has(prop)) {
        return (...a: unknown[]) => {
          const s = store();
          if (s.tx) return (s.tx as never as Record<string, (...x: unknown[]) => unknown>)[prop](...a);
          return scopedOp(s.ctx, (c) => (c as never as Record<string, (...x: unknown[]) => PromiseLike<unknown>>)[prop](...a));
        };
      }
      if (prop.startsWith("$") || prop.startsWith("_")) throw new Error(`db.${prop}는 지원하지 않습니다.`);
      return modelProxy(prop);
    },
  },
) as Db;

/** 연결 확인(`/healthz` 등). 세션 변수 없이 `SELECT 1`만 실행하므로 데이터에 접근하지 않는다. */
export async function pingDb(): Promise<boolean> {
  try {
    await rawPrisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

/** 프로세스 종료 시 연결을 닫는다(스크립트용). */
export async function closeDb() {
  await rawPrisma.$disconnect();
}

// ───────── 요청 진입점 ─────────

/**
 * 요청의 컨텍스트. **B2에서 세션 검증으로 교체한다.** 지금(v0)은 로컬 운영자 한 명이다.
 * 서버 배포 전에 이 함수가 세션 없이 운영자를 돌려주는 상태를 없애는 것이 게이트 G1이다.
 */
export async function requestContext(): Promise<TenantCtx> {
  return ctxOperator();
}

/** Server Action을 요청 컨텍스트 안에서 실행하도록 감싼다. 시그니처는 그대로 유지한다. */
export function defineAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args: A) => runAs(await requestContext(), () => fn(...args));
}

/** 서버 컴포넌트 페이지를 요청 컨텍스트 안에서 실행하도록 감싼다. */
export function definePage<P, R>(fn: (props: P) => Promise<R>): (props: P) => Promise<R> {
  return async (props: P) => runAs(await requestContext(), () => fn(props));
}
