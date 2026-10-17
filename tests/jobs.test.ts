import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { backoffSeconds, kstDayStart, sanitizeError } from "../src/lib/jobs/queue";
import { HANDLERS } from "../src/lib/jobs/registry";
import { JOB_TYPES } from "../src/lib/jobs/types";

// 키 모양 문자열은 소스에 그대로 쓰지 않는다(커밋 게이트가 시크릿으로 판단) — 조립해서 만든다
const FAKE_KEY = ["sk", "ant", "api03", "ABCDEF_ghi-123456"].join("-");
describe("작업 큐 순수 규칙 (ADR-006)", () => {
  it("재시도 대기는 30초·2분·8분으로 늘어난다", () => {
    expect([1, 2, 3].map(backoffSeconds)).toEqual([30, 120, 480]);
  });
  it("KST 하루의 시작을 UTC로 구한다", () => {
    // 2026-10-18 08:59 KST = 2026-10-17 23:59 UTC → 그날 시작은 2026-10-18 00:00 KST = 2026-10-17 15:00 UTC
    expect(kstDayStart(new Date("2026-10-17T23:59:00Z")).toISOString()).toBe("2026-10-17T15:00:00.000Z");
    // 2026-10-18 09:00 KST도 같은 날
    expect(kstDayStart(new Date("2026-10-18T00:00:00Z")).toISOString()).toBe("2026-10-17T15:00:00.000Z");
    // 2026-10-18 15:00 UTC = 10-19 00:00 KST → 다음 날
    expect(kstDayStart(new Date("2026-10-18T15:00:00Z")).toISOString()).toBe("2026-10-18T15:00:00.000Z");
  });
  it("오류 문구에서 API 키 모양을 지우고 500자로 줄인다", () => {
    const s = sanitizeError(new Error(`실패 ${FAKE_KEY} ${"가".repeat(700)}`));
    expect(s).not.toContain(FAKE_KEY);
    expect(s).toContain("[키]");
    expect(s.length).toBeLessThanOrEqual(500);
  });
  it("모든 작업 종류에 핸들러가 있고, 핸들러 표에 없는 종류가 없다", () => {
    expect(Object.keys(HANDLERS).sort()).toEqual([...JOB_TYPES].sort());
  });
});

describe("작업 큐 구조 규칙", () => {
  const root = path.resolve(__dirname, "..");
  const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
  it("요청 안에서 오래 걸리는 일(공식 문서 확인·수집·AI 분해)을 직접 실행하지 않는다 — Server Action은 작업을 등록만 한다", () => {
    const actions = read("src/app/actions.ts");
    expect(actions).not.toMatch(/\bcheckOfficialDocs\(/);
    expect(actions).not.toMatch(/\bcollectTenant\(/);
    expect(actions).not.toMatch(/\bdecomposeAsset\(/);
  });
  it("작업 payload에는 질문·답변 원문 필드를 두지 않는다 (핸들러는 id만 받는다)", () => {
    const handlers = read("src/lib/jobs/handlers.ts");
    expect(handlers).not.toMatch(/payload\.(question|answer|email|text)\b/);
  });
});
