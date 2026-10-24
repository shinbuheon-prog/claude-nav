import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { currentContext } from "./tenancy";

/**
 * 구조화 로그 (ADR-007, 게이트 G6). 한 줄 JSON을 표준 출력에 낸다(컨테이너에서는 CloudWatch가 수집).
 * 개인정보·비밀이 새지 않도록 **필드 허용 목록**으로만 남긴다: 허용되지 않은 키는 버리고, 문자열 값은 이메일·API 키 모양을 가리고 200자로 줄이며,
 * 객체·배열 값은 버린다. 질문 원문·답변·이메일·키·고객사명은 필드로 넘겨도 남지 않는다. 메시지(event)는 상수 문자열로 쓴다.
 * 요청 id·작업 id는 AsyncLocalStorage로 따라다니고, 테넌트 id는 DB 컨텍스트에서 가져온다.
 */
export type LogFields = Partial<{
  event: string;
  entry: string; // 진입점 이름(액션·페이지)
  route: string;
  role: string;
  status: string | number;
  ok: boolean;
  durationMs: number;
  jobType: string;
  jobId: string;
  attempt: number;
  maxAttempts: number;
  retry: boolean;
  count: number;
  pages: number;
  errorName: string;
  provider: string;
  model: string;
  purpose: string;
  tokensIn: number;
  tokensOut: number;
  costMicroUsd: number;
  scope: string;
  check: string;
  host: string;
  code: string;
  kind: string;
  severity: string;
  /** 답변 엔진 이름(own | storm | fake) — S1 */
  engine: string;
}>;

export const ALLOWED_FIELDS: ReadonlySet<string> = new Set([
  "entry", "route", "role", "status", "ok", "durationMs", "jobType", "jobId", "attempt", "maxAttempts", "retry", "count", "pages", "errorName",
  "provider", "model", "purpose", "tokensIn", "tokensOut", "costMicroUsd", "scope", "check", "host", "code", "kind", "severity", "engine",
]);

type Level = "debug" | "info" | "warn" | "error";
const RANK: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const als = new AsyncLocalStorage<{ requestId?: string; jobId?: string }>();
let sink: ((line: string, level: Level) => void) | null = null;

/** 테스트 전용: 출력을 가로챈다. */
export function __setLogSink(fn: ((line: string, level: Level) => void) | null) {
  if (!process.env.VITEST) throw new Error("__setLogSink는 테스트에서만 쓸 수 있습니다.");
  sink = fn;
}

export const newRequestId = () => randomUUID().replace(/-/g, "").slice(0, 16);
export const withLogContext = <T>(ctx: { requestId?: string; jobId?: string }, fn: () => T): T => als.run({ ...als.getStore(), ...ctx }, fn);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const KEY = /sk-ant-[A-Za-z0-9_-]+|AKIA[0-9A-Z]{16}/g;

/** 문자열 값에서 이메일·키 모양을 가리고 200자로 줄인다. */
export function scrub(s: string): string {
  return s.replace(EMAIL, "[이메일]").replace(KEY, "[키]").replace(/\s+/g, " ").slice(0, 200);
}

/** 허용된 키만 남기고, 값은 원시 타입만(문자열은 가림). 테스트에서 직접 검증한다. */
export function sanitizeFields(fields: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!ALLOWED_FIELDS.has(k)) continue;
    if (typeof v === "string") out[k] = scrub(v);
    else if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") out[k] = v;
  }
  return out;
}

function threshold(): number {
  const l = (process.env.LOG_LEVEL ?? "info") as Level;
  return RANK[l] ?? RANK.info;
}

function emit(level: Level, event: string, fields: LogFields, tenantId?: string | null) {
  if (RANK[level] < threshold()) return;
  const ctx = als.getStore();
  const rec = { ts: new Date().toISOString(), level, event: scrub(event), ...(ctx?.requestId ? { requestId: ctx.requestId } : {}), ...(ctx?.jobId ? { jobId: ctx.jobId } : {}), ...(tenantId ? { tenantId } : {}), ...sanitizeFields(fields as Record<string, unknown>) };
  const line = JSON.stringify(rec);
  if (sink) return sink(line, level);
  (level === "error" || level === "warn" ? console.error : console.log)(line);
}

/** 테넌트 id는 호출 지점의 DB 컨텍스트에서 얻는다(컨텍스트가 없으면 생략). tenancy는 log를 import하지 않아 순환이 없다. */
function tenantNow(): string | null {
  try {
    return currentContext().tenantId;
  } catch {
    return null;
  }
}

export const log = {
  debug: (event: string, f: LogFields = {}) => emit("debug", event, f, tenantNow()),
  info: (event: string, f: LogFields = {}) => emit("info", event, f, tenantNow()),
  warn: (event: string, f: LogFields = {}) => emit("warn", event, f, tenantNow()),
  error: (event: string, f: LogFields = {}) => emit("error", event, f, tenantNow()),
};
