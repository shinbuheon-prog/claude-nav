import { findEffectiveDate, htmlToText, normalizeBody } from "./diff";

/** RV-38: 공식 문서 수집. 요청은 호출하는 쪽(check.ts)이 호스트별 1초 간격으로 보낸다. */

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: "follow" }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

const MD_HOSTS = new Set(["support.claude.com", "platform.claude.com", "docs.claude.com"]);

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
    const res = await fetchImpl(fetchUrl, { headers: { "user-agent": userAgent(), accept: kind === "md" ? "text/markdown,text/plain;q=0.9" : "text/html" }, signal: ctl.signal, redirect: "follow" });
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
