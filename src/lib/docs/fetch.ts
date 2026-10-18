import { findEffectiveDate, htmlToText, normalizeBody } from "./diff";

/** RV-38: 공식 문서 수집. 요청은 호출하는 쪽(check.ts)이 호스트별 1초 간격으로 보낸다. */

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: "follow" | "manual" }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

const MD_HOSTS = new Set(["support.claude.com", "platform.claude.com", "docs.claude.com"]);

/**
 * 공식 문서 수집 허용 도메인 (SSRF 방지, B6). 환경 변수 OFFICIAL_DOC_ALLOWLIST(쉼표, 호스트 이름)로 바꾸고 기본은 아래 목록이다.
 * https만 허용하고, 사용자 정보·비표준 포트가 든 주소와 목록 밖 호스트는 요청하기 전에 거부한다. 리다이렉트도 한 단계씩 같은 규칙으로 확인한다.
 */
export const DEFAULT_ALLOWLIST = ["support.claude.com", "platform.claude.com", "docs.claude.com", "www.anthropic.com"];
export const docAllowlist = () => (process.env.OFFICIAL_DOC_ALLOWLIST?.trim() ? process.env.OFFICIAL_DOC_ALLOWLIST.split(",") : DEFAULT_ALLOWLIST).map((h) => h.trim().toLowerCase()).filter(Boolean);

export function assertAllowedUrl(raw: string, allow: string[] = docAllowlist()): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("허용되지 않는 주소(형식 오류)");
  }
  if (u.protocol !== "https:") throw new Error("허용되지 않는 주소(https만 허용)");
  if (u.username || u.password) throw new Error("허용되지 않는 주소(사용자 정보)");
  if (u.port) throw new Error("허용되지 않는 주소(포트 지정)");
  if (!allow.includes(u.hostname.toLowerCase())) throw new Error(`허용되지 않는 도메인: ${u.hostname}`);
  return u;
}

const MAX_REDIRECTS = 5;

/** 허용 도메인만 요청하는 fetch. 리다이렉트는 직접 따라가며 매번 허용 여부를 확인한다. */
export async function fetchAllowed(url: string, fetchImpl: FetchLike, init: { headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  let current = assertAllowedUrl(url).toString();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(current, { ...init, redirect: "manual" });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = assertAllowedUrl(new URL(res.headers.get("location")!, current).toString()).toString();
      continue;
    }
    return res;
  }
  throw new Error("리다이렉트가 너무 많습니다");
}

export function userAgent(): string {
  const contact = process.env.DOCS_CHECK_CONTACT ?? "https://classmethod.jp";
  return `claude-nav-docs-check/0.1 (+${contact})`;
}

/** 호스트가 .md 원문을 내려주는 곳이면 URL 뒤에 .md를 붙인다. 아니면 HTML 그대로. */
export function sourceFor(url: string): { fetchUrl: string; kind: "md" | "html" } {
  const u = new URL(url);
  if (MD_HOSTS.has(u.hostname)) {
    u.search = "";
    u.hash = "";
    u.pathname = `${u.pathname.replace(/\/+$/, "")}.md`;
    return { fetchUrl: u.toString(), kind: "md" };
  }
  return { fetchUrl: url, kind: "html" };
}

export type Fetched = { body: string; bytes: number; effectiveOn: string | null; kind: "md" | "html" };

export async function fetchDocBody(url: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, timeoutMs = 20_000): Promise<Fetched> {
  const { fetchUrl, kind } = sourceFor(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchAllowed(fetchUrl, fetchImpl, { headers: { "user-agent": userAgent(), accept: kind === "md" ? "text/markdown,text/plain;q=0.9" : "text/html" }, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.text();
    if (!raw.trim()) throw new Error("빈 응답");
    if (kind === "md") {
      // .md 주소가 HTML 오류 페이지를 200으로 돌려주는 경우를 걸러낸다
      if (/^\s*<(!doctype|html)/i.test(raw)) throw new Error("마크다운이 아니라 HTML이 돌아왔습니다");
      const body = normalizeBody(raw);
      return { body, bytes: Buffer.byteLength(raw, "utf8"), effectiveOn: findEffectiveDate(body), kind };
    }
    const text = htmlToText(raw);
    if (text.length < 200) throw new Error("본문을 추출하지 못했습니다");
    const body = normalizeBody(text);
    return { body, bytes: Buffer.byteLength(raw, "utf8"), effectiveOn: findEffectiveDate(body), kind };
  } finally {
    clearTimeout(timer);
  }
}
