// 데모 화면 캡처 (DM-83·86). 시연용 가상 데이터와 샘플 시나리오를 넣고, 필요한 영역만 2배 해상도로 찍은 뒤, 넣은 데이터를 지운다.
// 전제: `npm run dev`가 3000번에서 돌고 있어야 한다. 실행: npm run demo:capture [-- --keep]  (--keep: 데이터를 지우지 않음)
// 일부러 찍지 않는 화면: /assets(파일명에 고객사명이 있을 수 있음), /review 일반 탭(후보 본문에 고객 정보가 있을 수 있음).
// /insights·홈은 승인된 실제 FAQ가 쌓인 뒤에 다시 넣는다(지금은 대부분 "집계 대기"라 소개용으로 약함).
// 고객용 화면에서는 내부 결정 번호(RV-49, F3-78 …)가 든 괄호 표기를 지운다.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, type Locator, type Page } from "playwright-core";
import { signDevSession } from "../../src/lib/auth/dev";
import { SESSION_COOKIE } from "../../src/lib/auth/types";
import { closeDb, ctxOperator, db, runAs } from "../../src/lib/tenancy";

const BASE = process.env.DEMO_BASE ?? "http://localhost:3000";
const OUT = path.resolve(process.cwd(), "docs/demo/img");
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));
if (!CHROME) throw new Error("Chrome 또는 Edge를 찾지 못했습니다.");
fs.mkdirSync(OUT, { recursive: true });

const run = (script: string, args: string[] = []) => execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", script, ...args], { stdio: "inherit" });
const keep = process.argv.includes("--keep");
run("scripts/dev/seed-usage-demo.mts");
run("scripts/dev/seed-docs-demo.mts");

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, locale: "ko-KR" });
// 운영자 화면은 로그인이 필요하다(B2). 개발용 서명 쿠키를 직접 만들어 넣는다 — 운영에서는 이 공급자가 꺼져 있어 쓸 수 없다.
await ctx.addCookies([{ name: SESSION_COOKIE, value: signDevSession({ userId: "demo-capture", email: "capture@dev.local", role: "cm_operator", tenantId: null, expiresAt: Date.now() + 3600_000, provider: "dev" }), url: BASE, httpOnly: true, sameSite: "Lax" }]);
const page = await ctx.newPage();

/** 개발 서버 표시를 숨기고, 내부 결정 번호가 든 괄호 표기를 지운다. */
async function prepare(p: Page) {
  await p.addStyleTag({ content: "nextjs-portal{display:none !important}" });
  await p.evaluate(() => {
    const re = /\s*[（(][^()（）]*\b(?:RV|F\d|R\d)-[^()（）]*[)）]/g;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const n of nodes) if (re.test(n.data)) n.data = n.data.replace(re, "");
  });
}
/** 가장 가까운 카드(shadcn Card의 data-slot) */
const cardOf = (l: Locator) => l.first().locator("xpath=ancestor::*[@data-slot='card'][1]");

async function clip(name: string, top: Locator, bottom: Locator = top, tight = false, pg: Page = page) {
  const t = (await top.first().boundingBox())!;
  const b = (await bottom.first().boundingBox())!;
  const main = (await pg.locator("main").boundingBox())!;
  const y = Math.max(0, t.y - 10);
  await pg.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true, clip: tight ? { x: Math.max(0, t.x - 8), y, width: t.width + 16, height: b.y + b.height + 10 - y } : { x: main.x - 8, y, width: main.width + 16, height: b.y + b.height + 10 - y } });
  console.log("saved", name);
}

try {
  // 사용량·시트 대시보드 (가상 데이터): 위쪽(배너·지표·추이)과 아래쪽(부서·모델)
  await page.goto(`${BASE}/usage`, { waitUntil: "networkidle" });
  await prepare(page);
  await clip("usage_top", page.getByText("시연 데이터 —").first(), cardOf(page.getByText("일별 비용 추이 (최근 40일)")));
  await clip("usage_groups", cardOf(page.getByText("부서(RBAC 그룹)별 비용·토큰")), cardOf(page.getByText("모델 비중")));

  // 검수 큐 "재확인" 탭 — 샘플 문서 변경과 FAQ 체크리스트
  await page.goto(`${BASE}/review?batch=reconfirm`, { waitUntil: "networkidle" });
  await prepare(page);
  await clip("reconfirm", cardOf(page.locator("main a", { hasText: "(시연용 샘플) 공식 문서" })));

  // 문의 테스트 — 샘플 FAQ 두 건에 대한 답: 확인 완료(A 등급)와 재확인 중
  const ask = async (q: string, plan: string, name: string) => {
    await page.goto(`${BASE}/ask`, { waitUntil: "networkidle" });
    await page.fill("textarea[name=question]", q);
    await page.selectOption("select[name=plan]", plan);
    await page.click("main button[type=submit]"); // 헤더의 로그아웃 버튼과 구분
    await page.waitForSelector("text=사람 판정", { timeout: 20000 });
    await prepare(page);
    await clip(name, cardOf(page.getByText("사람 판정")).first(), undefined, true);
  };
  await ask("(시연용 샘플) 관리자가 조직 단위로 켜고 끌 수 있는 기능이 있나요?", "team", "ask_cleared");
  await ask("(시연용 샘플) 사용자 초대는 누가 할 수 있나요?", "", "ask_pending");

  // 고객 화면(S3): 시연 테넌트의 임직원으로 문의창구·확정 FAQ. 운영자 콘솔이 아니라 고객이 보는 화면이다
  const demoTenant = await runAs(ctxOperator(), () => db.tenant.findFirst({ where: { name: { startsWith: "시연 테넌트" } }, select: { id: true } }));
  if (demoTenant) {
    const mctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, locale: "ko-KR" });
    await mctx.addCookies([{ name: SESSION_COOKIE, value: signDevSession({ userId: "demo-member", email: "member@dev.local", role: "member", tenantId: demoTenant.id, expiresAt: Date.now() + 3600_000, provider: "dev" }), url: BASE, httpOnly: true, sameSite: "Lax" }]);
    const mp = await mctx.newPage();
    await mp.goto(`${BASE}/app`, { waitUntil: "networkidle" });
    await mp.fill("textarea[name=question]", "(시연용 샘플) 관리자가 조직 단위로 켜고 끌 수 있는 기능이 있나요?");
    await mp.click("main button[type=submit]");
    await mp.waitForSelector("text=근거", { timeout: 20000 });
    await prepare(mp);
    await clip("app_ask", mp.locator("main h1"), cardOf(mp.getByText("근거", { exact: true }).first()), false, mp);
    await mp.goto(`${BASE}/app/faq`, { waitUntil: "networkidle" });
    await prepare(mp);
    await clip("app_faq", mp.locator("main h1"), mp.locator("main [data-slot='card']").nth(1), false, mp);
  } else {
    console.log("시연 테넌트가 없어 고객 화면은 찍지 않았습니다.");
  }
} finally {
  await browser.close();
  await closeDb();
  if (!keep) {
    run("scripts/dev/seed-docs-demo.mts", ["--clean"]);
    run("scripts/dev/seed-usage-demo.mts", ["--clean"]);
  }
}
