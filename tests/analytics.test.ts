import { describe, expect, it } from "vitest";
import { buildQuery, centsToUsd, groupLabel, isActivityProvisional, isCostProvisional, isPeriodExpired, maskEmail, parseLatestAvailable, seatMetrics, shares, splitWindows } from "../src/lib/analytics/calc";
import { AnalyticsClient, ApiError, AuthError, type AnalyticsFetch } from "../src/lib/analytics/client";
import { createMockFetch } from "../src/lib/analytics/mock";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("금액 파싱 (F3-75)", () => {
  it("센트 소수 문자열을 달러 2자리로, 부동소수 없이", () => {
    expect(centsToUsd("41280.000000")).toBe("412.80");
    expect(centsToUsd("5")).toBe("0.05");
    expect(centsToUsd("0.4")).toBe("0.00");
    expect(centsToUsd("0.5")).toBe("0.01"); // 절반 올림
    expect(centsToUsd("99999999999999999.990000")).toBe("1000000000000000.00"); // 큰 값도 정밀도 유지
    expect(centsToUsd("-250.000000")).toBe("-2.50");
    expect(centsToUsd(null)).toBeNull();
    expect(centsToUsd("abc")).toBeNull();
  });
});

describe("잠정 판정 (F3-67·80)", () => {
  const now = d("2026-10-17");
  it("활동 지표는 최근 3일이 잠정", () => {
    expect(isActivityProvisional("2026-10-16", now)).toBe(true);
    expect(isActivityProvisional("2026-10-15", now)).toBe(true);
    expect(isActivityProvisional("2026-10-14", now)).toBe(false);
  });
  it("비용은 data_refreshed_at 이후이거나 월 마감 7일 안이면 잠정", () => {
    const refreshed = new Date("2026-10-17T00:00:00Z");
    expect(isCostProvisional("2026-10-17", refreshed, new Date("2026-12-20T00:00:00Z"))).toBe(true); // 갱신 이후 구간
    expect(isCostProvisional("2026-10-05", null, now)).toBe(true); // 진행 중인 달
    expect(isCostProvisional("2026-09-20", null, d("2026-10-06"))).toBe(true); // 9월 마감 후 6일
    expect(isCostProvisional("2026-09-20", null, d("2026-10-08"))).toBe(false); // 마감 후 7일 지남
  });
});

describe("구간 분할·질의 만들기", () => {
  it("31일 단위로 쪼갠다", () => {
    const w = splitWindows(d("2026-09-01"), d("2026-10-17"));
    expect(w.map((x) => [x.start.toISOString().slice(0, 10), x.end.toISOString().slice(0, 10)])).toEqual([["2026-09-01", "2026-10-02"], ["2026-10-02", "2026-10-17"]]);
  });
  it("목록 파라미터는 대괄호 표기로 반복, 빈 값은 보내지 않는다", () => {
    expect(buildQuery({ starting_at: "2026-10-01", "group_by": ["model", "product"], limit: 31, page: undefined, x: "" })).toBe("starting_at=2026-10-01&group_by%5B%5D=model&group_by%5B%5D=product&limit=31");
  });
  it("400 메시지에서 최신 가능일을 뽑는다 (추정)", () => {
    expect(parseLatestAvailable("Data for 2026-10-17 is not available. Most recent available day: 2026-10-15")).toBe("2026-10-15");
    expect(parseLatestAvailable("bad request")).toBeNull();
  });
});

describe("개인정보·표시 (F3-73·76)", () => {
  it("이메일 마스킹", () => {
    expect(maskEmail("kim.cs@example.com")).toBe("ki***@example.com");
    expect(maskEmail(null)).toBe("—");
  });
  it("보존 기간이 지난 달 판정", () => {
    expect(isPeriodExpired("2025-08", 13, d("2026-10-17"))).toBe(true); // 2025-09-01 끝 < 2025-09-17
    expect(isPeriodExpired("2025-10", 13, d("2026-10-17"))).toBe(false);
  });
  it("그룹 표시 이름: 매핑 없으면 id 끝 4자리", () => {
    const names = new Map([["rbac_group_0001a1b2", "영업팀"]]);
    expect(groupLabel("rbac_group_0001a1b2", names)).toBe("영업팀");
    expect(groupLabel("rbac_group_0002c3d4", names)).toBe("그룹 …c3d4");
    expect(groupLabel(null, names)).toBe("미분류");
  });
});

describe("시트 지표 (F3-71·80)", () => {
  it("응답의 사용률을 우선하고, 없으면 MAU÷시트", () => {
    expect(seatMetrics({ assignedSeats: 50, mau: 30, monthlyAdoption: 0.6, pendingInvites: 3 })).toEqual({ utilization: 0.6, unused: 20 });
    expect(seatMetrics({ assignedSeats: 50, mau: 30, monthlyAdoption: null, pendingInvites: null })).toEqual({ utilization: 0.6, unused: 20 });
  });
  it("시트 수를 모르면 집계 대기(null)", () => {
    expect(seatMetrics({ assignedSeats: null, mau: 30, monthlyAdoption: null, pendingInvites: null })).toEqual({ utilization: null, unused: null });
  });
  it("비중 계산, 합이 0이면 빈 목록", () => {
    expect(shares([{ value: 1 }, { value: 3 }]).map((r) => r.share)).toEqual([0.25, 0.75]);
    expect(shares([{ value: 0 }])).toEqual([]);
  });
});

describe("API 클라이언트 (F3-77)", () => {
  const fast = { maxRpm: 0, sleep: async () => {} };
  const res = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ ok: status < 400, status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

  it("키와 버전 헤더를 보내고 질의를 대괄호 표기로 만든다", async () => {
    let seen: { url: string; headers: Record<string, string> } | null = null;
    const f: AnalyticsFetch = async (url, init) => ((seen = { url, headers: init.headers }), res(200, { data: [] }));
    await new AnalyticsClient({ apiKey: "k", fetchImpl: f, ...fast }).get("/summaries", { starting_date: "2026-10-01", "group_by": ["rbac_group_id"] });
    expect(seen!.url).toBe("https://api.anthropic.com/v1/organizations/analytics/summaries?starting_date=2026-10-01&group_by%5B%5D=rbac_group_id");
    expect(seen!.headers["x-api-key"]).toBe("k");
    expect(seen!.headers["anthropic-version"]).toBe("2023-06-01");
  });
  it("401·403은 AuthError, 재시도하지 않는다", async () => {
    let n = 0;
    const f: AnalyticsFetch = async () => (n++, res(403, "forbidden"));
    await expect(new AnalyticsClient({ apiKey: "k", fetchImpl: f, ...fast }).get("/summaries")).rejects.toBeInstanceOf(AuthError);
    expect(n).toBe(1);
  });
  it("400은 ApiError에 최신 가능일을 담는다", async () => {
    const f: AnalyticsFetch = async () => res(400, "most recent available day is 2026-10-15");
    const e = (await new AnalyticsClient({ apiKey: "k", fetchImpl: f, ...fast }).get("/summaries").catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.latestAvailable).toBe("2026-10-15");
  });
  it("429는 Retry-After만큼 쉬고 다시 시도하며, 3회를 넘기면 실패한다", async () => {
    const waits: number[] = [];
    let n = 0;
    const f: AnalyticsFetch = async () => (n++ < 2 ? res(429, "slow down", { "retry-after": "7" }) : res(200, { data: [1] }));
    const c = new AnalyticsClient({ apiKey: "k", fetchImpl: f, maxRpm: 0, sleep: async (ms) => void waits.push(ms) });
    expect(await c.get("/x")).toEqual({ data: [1] });
    expect(waits).toEqual([7000, 7000]);
    const always: AnalyticsFetch = async () => res(429, "slow");
    await expect(new AnalyticsClient({ apiKey: "k", fetchImpl: always, ...fast }).get("/x")).rejects.toBeInstanceOf(ApiError);
  });
  it("5xx는 두 번까지 다시 시도한다", async () => {
    let n = 0;
    const f: AnalyticsFetch = async () => (n++ < 2 ? res(503, "down") : res(200, { data: [] }));
    await new AnalyticsClient({ apiKey: "k", fetchImpl: f, ...fast }).get("/x");
    expect(n).toBe(3);
  });
  it("분당 상한: 호출 사이 최소 간격을 지킨다 (30rpm = 2초)", async () => {
    const waits: number[] = [];
    let t = 1_000_000;
    const f: AnalyticsFetch = async () => res(200, { data: [] });
    const c = new AnalyticsClient({ apiKey: "k", fetchImpl: f, maxRpm: 30, now: () => t, sleep: async (ms) => void ((t += ms), waits.push(ms)) });
    await c.get("/a");
    await c.get("/b");
    expect(waits).toEqual([2000]);
  });
  it("list는 next_page 커서를 따라가며 마지막 data_refreshed_at을 돌려준다", async () => {
    const pages = [{ data: [1, 2], next_page: "p2", data_refreshed_at: "2026-10-17T01:00:00Z" }, { data: [3], next_page: null, data_refreshed_at: "2026-10-17T02:00:00Z" }];
    const urls: string[] = [];
    let i = 0;
    const f: AnalyticsFetch = async (url) => (urls.push(url), res(200, pages[i++]));
    const r = await new AnalyticsClient({ apiKey: "k", fetchImpl: f, ...fast }).list<number>("/cost_report", { starting_at: "2026-10-01" });
    expect(r.rows).toEqual([1, 2, 3]);
    expect(r.refreshedAt).toBe("2026-10-17T02:00:00Z");
    expect(urls[1]).toContain("page=p2");
    expect(urls[1]).toContain("starting_at=2026-10-01"); // 커서와 함께 질의는 그대로
  });
  it("모의 서버: 너무 최근 날짜는 400, 31일 초과 구간은 400", async () => {
    const f = createMockFetch({ now: new Date("2026-10-17T10:00:00Z"), lagDays: 2 });
    const c = new AnalyticsClient({ apiKey: "k", fetchImpl: f as AnalyticsFetch, ...fast });
    const e = (await c.get("/summaries", { starting_date: "2026-10-10", ending_date: "2026-10-18" }).catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.latestAvailable).toBe("2026-10-15");
    const long = (await c.get("/cost_report", { starting_at: "2026-08-01T00:00:00Z", ending_at: "2026-10-01T00:00:00Z" }).catch((x: unknown) => x)) as ApiError;
    expect(long.status).toBe(400);
  });
});
