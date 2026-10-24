import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderDailySummary, type DailyFacts } from "../src/lib/alerts/daily";
import { __setNotifier, alertRecipients, getNotifier, logNotifier, sesNotifier } from "../src/lib/alerts/notifiers";
import { assertAllowedUrl, docAllowlist, fetchAllowed, type FetchLike } from "../src/lib/docs/fetch";
import { ALLOWED_FIELDS, __setLogSink, log, newRequestId, sanitizeFields, scrub, withLogContext } from "../src/lib/log";
import { csvCell, toCsv, toJson } from "../src/lib/offboarding/export";
import { addDays, checkDeletionApproval, renderDeletionCertificate } from "../src/lib/offboarding/flow";
import { daysAgo, monthsAgo } from "../src/lib/retention/purge";

// 키 모양 문자열은 소스에 그대로 쓰지 않는다(커밋 게이트가 시크릿으로 판단) — 조립해서 만든다
const FAKE_KEY = ["sk", "ant", "api03", "ABCDEF_ghi-123456"].join("-");

afterEach(() => {
  vi.unstubAllEnvs();
  __setLogSink(null);
  __setNotifier(null);
});

describe("구조화 로그 (ADR-007, G6)", () => {
  const capture = () => {
    const lines: Record<string, unknown>[] = [];
    __setLogSink((l) => lines.push(JSON.parse(l)));
    return lines;
  };
  it("허용된 필드만 남기고, 질문·이메일·키 같은 필드는 이름이 허용 목록에 없어 버려진다", () => {
    const lines = capture();
    log.info("action", { entry: "askAction", durationMs: 12, question: "우리 회사 보안 정책은?", email: "a@x.test", apiKey: FAKE_KEY, body: { a: 1 } } as never);
    expect(lines[0]).toMatchObject({ level: "info", event: "action", entry: "askAction", durationMs: 12 });
    const text = JSON.stringify(lines[0]);
    for (const leak of ["우리 회사", "a@x.test", FAKE_KEY, "question", "email", "apiKey", "body"]) expect(text, leak).not.toContain(leak);
  });
  it("허용된 필드의 문자열 값도 이메일·키 모양을 가리고 200자로 줄인다, 객체·배열·NaN 값은 버린다", () => {
    expect(scrub(`문의: someone@example.com 키 ${FAKE_KEY}`)).toBe("문의: [이메일] 키 [키]");
    expect(scrub("가".repeat(500)).length).toBe(200);
    const f = sanitizeFields({ errorName: "Error: a@x.test", count: 3, ok: true, durationMs: Number.NaN, kind: { x: 1 }, scope: ["a"] });
    expect(f).toEqual({ errorName: "Error: [이메일]", count: 3, ok: true });
  });
  it("메시지(event)도 가린다", () => {
    const lines = capture();
    log.warn("실패 a@x.test");
    expect(lines[0].event).toBe("실패 [이메일]");
  });
  it("요청 id·작업 id가 비동기 호출을 따라간다", async () => {
    const lines = capture();
    const rid = newRequestId();
    await withLogContext({ requestId: rid }, async () => {
      await Promise.resolve();
      log.info("a");
      await withLogContext({ jobId: "job-1" }, async () => {
        await new Promise((r) => setTimeout(r, 1));
        log.info("b");
      });
    });
    log.info("c");
    expect(lines[0]).toMatchObject({ event: "a", requestId: rid });
    expect(lines[1]).toMatchObject({ event: "b", requestId: rid, jobId: "job-1" });
    expect(lines[2].requestId).toBeUndefined();
    expect(rid).toMatch(/^[0-9a-f]{16}$/);
  });
  it("LOG_LEVEL 아래 수준은 내지 않는다", () => {
    const lines = capture();
    vi.stubEnv("LOG_LEVEL", "warn");
    log.info("x");
    log.debug("y");
    log.warn("z");
    expect(lines.map((l) => l.event)).toEqual(["z"]);
  });
  it("허용 필드 목록에 개인정보를 담을 만한 이름이 없다", () => {
    for (const bad of ["question", "answer", "email", "name", "text", "body", "message", "key", "secret", "token", "password", "tenantName", "filename"]) expect(ALLOWED_FIELDS.has(bad), bad).toBe(false);
  });
  it("앱 코드(src)는 console을 쓰지 않는다 — log.ts만 출력한다", () => {
    const root = path.resolve(__dirname, "../src");
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(root).filter((x) => /\.(ts|tsx)$/.test(x))) {
      if (f.endsWith(`${path.sep}log.ts`)) continue;
      expect(fs.readFileSync(f, "utf8"), path.relative(root, f)).not.toMatch(/\bconsole\.(log|warn|error|info|debug)\b/);
    }
  });
});

describe("공식 문서 수집 허용 도메인 (SSRF 방지)", () => {
  it("기본 목록의 https 주소만 통과한다", () => {
    expect(assertAllowedUrl("https://support.claude.com/en/articles/1-x").hostname).toBe("support.claude.com");
    expect(assertAllowedUrl("https://WWW.Anthropic.com/legal/commercial-terms").hostname).toBe("www.anthropic.com");
    for (const bad of ["http://support.claude.com/x", "https://evil.example/x", "https://support.claude.com.evil.example/x", "https://user:pw@support.claude.com/x", "https://support.claude.com:8443/x", "ftp://support.claude.com/x", "file:///etc/passwd", "https://169.254.169.254/latest/meta-data", "https://localhost/x", "not a url"]) {
      expect(() => assertAllowedUrl(bad), bad).toThrow("허용되지 않는");
    }
  });
  it("환경 변수로 목록을 바꿀 수 있다(비우면 기본값)", () => {
    vi.stubEnv("OFFICIAL_DOC_ALLOWLIST", " Docs.Example.com , other.example.com ");
    expect(docAllowlist()).toEqual(["docs.example.com", "other.example.com"]);
    expect(assertAllowedUrl("https://docs.example.com/a").hostname).toBe("docs.example.com");
    expect(() => assertAllowedUrl("https://support.claude.com/a")).toThrow();
    vi.stubEnv("OFFICIAL_DOC_ALLOWLIST", "");
    expect(docAllowlist()).toContain("support.claude.com");
  });
  const res = (status: number, location?: string) => ({ ok: status < 400, status, headers: { get: (n: string) => (n.toLowerCase() === "location" ? (location ?? null) : null) }, text: async () => "본문" });
  it("리다이렉트는 한 단계씩 따라가며 매번 허용 여부를 확인한다", async () => {
    const seen: string[] = [];
    const f: FetchLike = async (url, init) => {
      seen.push(url);
      expect(init?.redirect).toBe("manual");
      if (url.endsWith("/a")) return res(301, "/b"); // 상대 경로
      if (url.endsWith("/b")) return res(302, "https://platform.claude.com/c");
      return res(200);
    };
    const r = await fetchAllowed("https://support.claude.com/a", f);
    expect(r.status).toBe(200);
    expect(seen).toEqual(["https://support.claude.com/a", "https://support.claude.com/b", "https://platform.claude.com/c"]);
  });
  it("허용 목록 밖으로 리다이렉트되면 그 주소를 요청하지 않고 거부한다", async () => {
    const seen: string[] = [];
    const f: FetchLike = async (url) => {
      seen.push(url);
      return res(302, "https://169.254.169.254/latest/meta-data");
    };
    await expect(fetchAllowed("https://support.claude.com/a", f)).rejects.toThrow("허용되지 않는 도메인");
    expect(seen).toEqual(["https://support.claude.com/a"]);
  });
  it("리다이렉트 고리는 5번까지만", async () => {
    let n = 0;
    const f: FetchLike = async () => res(302, `/loop${n++}`);
    await expect(fetchAllowed("https://support.claude.com/a", f)).rejects.toThrow("리다이렉트가 너무 많습니다");
  });
  it("허용되지 않는 주소는 요청 자체를 하지 않는다", async () => {
    const f = vi.fn();
    await expect(fetchAllowed("https://evil.example/a", f as never)).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });
});

describe("내보내기 형식 (ADR-011)", () => {
  it("CSV 셀: 따옴표 이스케이프, 객체는 JSON, 수식 시작 문자는 '로 무력화(CSV 인젝션)", () => {
    expect(csvCell('말 "인용"')).toBe('"말 ""인용"""');
    expect(csvCell({ a: BigInt(1) })).toBe('"{""a"":""1""}"');
    for (const f of ["=SUM(A1)", "+1", "-1", "@cmd", "\tx"]) expect(csvCell(f), f).toBe(`"'${f}"`);
    expect(csvCell(null)).toBe('""');
    expect(csvCell(new Date("2026-10-18T00:00:00Z"))).toBe('"2026-10-18T00:00:00.000Z"');
  });
  it("표를 CSV로: 모든 행의 열을 합치고, 비면 빈 문자열", () => {
    expect(toCsv([])).toBe("");
    expect(toCsv([{ a: 1 }, { a: 2, b: "x" }])).toBe('"a","b"\n"1",""\n"2","x"\n');
  });
  it("JSON 직렬화는 BigInt를 문자열로 바꾼다", () => {
    expect(JSON.parse(toJson({ n: BigInt(5) }))).toEqual({ n: "5" });
  });
});

describe("삭제 승인 규칙·증빙서 (ADR-011, P2)", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const del = { status: "requested", notBefore: d("2026-11-17") };
  const exp = { status: "ready", confirmedAt: new Date() };
  it("30일 유예는 통보일 다음 날부터가 아니라 통보일 + 30일", () => {
    expect(addDays("2026-10-18", 30)).toBe("2026-11-17");
    expect(addDays("2026-12-20", 30)).toBe("2027-01-19");
  });
  it("승인 조건: 내보내기 준비·고객 수령 확인·유예 경과·요청 상태", () => {
    expect(checkDeletionApproval(del, exp, "2026-11-17")).toEqual({ ok: true });
    expect(checkDeletionApproval(del, exp, "2026-11-16")).toMatchObject({ ok: false, reason: expect.stringContaining("유예 기간") });
    expect(checkDeletionApproval(del, { status: "ready", confirmedAt: null }, "2026-12-01")).toMatchObject({ ok: false, reason: expect.stringContaining("수령 확인") });
    expect(checkDeletionApproval(del, { status: "requested", confirmedAt: new Date() }, "2026-12-01")).toMatchObject({ ok: false });
    expect(checkDeletionApproval(del, null, "2026-12-01")).toMatchObject({ ok: false });
    expect(checkDeletionApproval({ ...del, status: "approved" }, exp, "2026-12-01")).toMatchObject({ ok: false });
    expect(checkDeletionApproval({ status: "requested", notBefore: null }, exp, "2026-12-01")).toMatchObject({ ok: false });
  });
  it("증빙서에는 건수·날짜만 있고 개인정보·고객사명이 없다", () => {
    const text = renderDeletionCertificate({ tenantRef: "11111111-1111-4111-8111-111111111111", noticeDate: d("2026-10-18"), approvedAt: d("2026-11-18"), completedAt: d("2026-11-18"), evidence: { inquiries: 12, users: 3, secretDeleted: true } });
    expect(text).toContain("해지 통보일: 2026-10-18");
    expect(text).toContain("inquiries: 12건");
    expect(text).toContain("secretDeleted: 삭제함");
    expect(text).toContain("35일");
  });
});

describe("알림 어댑터·일일 요약 (ADR-007)", () => {
  it("개발은 log, 운영은 지정 필수·ses만(log 거부), 모르는 이름 거부", () => {
    vi.stubEnv("ALERT_PROVIDER", "");
    expect(getNotifier().name).toBe("log");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getNotifier()).toThrow();
    vi.stubEnv("ALERT_PROVIDER", "log");
    expect(() => getNotifier()).toThrow("운영에서는 log");
    vi.stubEnv("ALERT_PROVIDER", "ses");
    expect(getNotifier().name).toBe("ses");
    vi.stubEnv("ALERT_PROVIDER", "pager");
    expect(() => getNotifier()).toThrow();
  });
  it("수신자는 쉼표 목록에서 읽는다", () => {
    vi.stubEnv("ALERT_RECIPIENTS", " a@x.test, b@x.test ,");
    expect(alertRecipients()).toEqual(["a@x.test", "b@x.test"]);
  });
  it("log 어댑터는 제목·본문·수신자를 로그에 쓰지 않는다(종류·등급만)", async () => {
    const lines: string[] = [];
    __setLogSink((l) => lines.push(l));
    await logNotifier.send({ subject: "[P1] 비밀 제목", body: "본문 someone@x.test", severity: "P1", kind: "ai.limit_warn" }, ["x@y.test"]);
    const t = lines.join("");
    expect(t).toContain("ai.limit_warn");
    for (const leak of ["비밀 제목", "someone@x.test", "x@y.test"]) expect(t).not.toContain(leak);
  });
  it("ses 어댑터: 요청 형태(발신·수신·제목·본문)와 설정 누락 거부 (가짜 클라이언트, 실제 발송은 미검증)", async () => {
    vi.stubEnv("SES_FROM", "noreply@example.test");
    let sent: { op: string; input: Record<string, unknown> } | null = null;
    const n = sesNotifier({ send: async (c) => void (sent = c as typeof sent) });
    await n.send({ subject: "S", body: "B", severity: "P3", kind: "daily_summary" }, ["a@x.test", "b@x.test"]);
    expect(sent!.input).toMatchObject({ FromEmailAddress: "noreply@example.test", Destination: { ToAddresses: ["a@x.test", "b@x.test"] }, Content: { Simple: { Subject: { Data: "S" }, Body: { Text: { Data: "B" } } } } });
    await expect(n.send({ subject: "S", body: "B", severity: "P3", kind: "k" }, [])).rejects.toThrow("수신자");
    vi.stubEnv("SES_FROM", "");
    await expect(n.send({ subject: "S", body: "B", severity: "P3", kind: "k" }, ["a@x.test"])).rejects.toThrow("SES_FROM");
  });
  const facts = (over: Partial<DailyFacts> = {}): DailyFacts => ({ day: "2026-10-18", failedJobs: {}, stalledJobs: 0, reconfirmPending: 0, reconfirmOldestDays: null, unsentAlerts: 0, engineUnavailable: 0, aiTodayMicro: 1_500_000, aiDayLimitMicro: 5_000_000, aiNearLimitTenants: 0, lastPurge: null, ...over });
  it("일일 요약: 문제가 없으면 '확인 필요'가 없고, 있으면 건수가 제목에 들어간다", () => {
    const quiet = renderDailySummary(facts());
    expect(quiet.attention).toBe(0);
    expect(quiet.subject).toBe("[claude-nav] 일일 요약 2026-10-18");
    expect(quiet.body).toContain("작업 실패(최근 24시간): 없음");
    expect(quiet.body).toContain("오늘 $1.50 / 일 상한 $5.00");
    const busy = renderDailySummary(facts({ failedJobs: { "docs.check": 2, "analytics.collect": 1 }, stalledJobs: 1, reconfirmPending: 4, reconfirmOldestDays: 5, aiNearLimitTenants: 1, unsentAlerts: 2 }));
    expect(busy.attention).toBe(3 + 1 + 1 + 1 + 1);
    expect(busy.subject).toContain("확인 필요 7건");
    expect(busy.body).toContain("docs.check 2건, analytics.collect 1건");
    expect(busy.body).toContain("RB-8");
  });
  it("일일 요약 본문에는 개인정보가 들어갈 자리가 없다 (건수·종류·기간만)", () => {
    const r = renderDailySummary(facts({ failedJobs: { "docs.check": 1 } }));
    expect(r.body).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/);
  });
});

describe("보존 계산", () => {
  it("개월·일 단위 기준 시각", () => {
    expect(monthsAgo(new Date("2026-10-18T00:00:00Z"), 13).toISOString().slice(0, 10)).toBe("2025-09-18");
    expect(monthsAgo(new Date("2026-10-18T00:00:00Z"), 36).toISOString().slice(0, 10)).toBe("2023-10-18");
    expect(daysAgo(new Date("2026-10-18T00:00:00Z"), 90).toISOString().slice(0, 10)).toBe("2026-07-20");
  });
});
