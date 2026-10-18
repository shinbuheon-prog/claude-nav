// 컨테이너 이미지·운영 모드 기동 검증 (B7, 게이트 G8 일부). AWS 없이 이 PC(또는 CI)의 Docker로 돈다.
//   npm run deploy:verify            전체(이미지 빌드 → 빈 DB 마이그레이션·역할 프로비저닝 → 운영 설정으로 기동 → 검사 → 정리)
//   npm run deploy:verify -- --keep  끝나도 컨테이너를 남긴다(디버깅)
// 검사: 비루트 실행, /healthz·/readyz, 로그인 전 리다이렉트, 헤더, 작업자 파이썬 파서, 구조화 로그,
//       그리고 **개발용 설정(dev 인증·로컬 저장소·fake AI 등)을 운영 모드로 띄우면 /readyz가 막는지**.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

const keep = process.argv.includes("--keep");
const root = process.cwd();
const compose = ["compose", "-f", path.join(root, "deploy/compose.verify.yml")];
const secretEnv = { VERIFY_OWNER_PASSWORD: randomBytes(12).toString("hex"), VERIFY_APP_PASSWORD: randomBytes(12).toString("hex"), VERIFY_WEB_PORT: process.env.VERIFY_WEB_PORT ?? "13000" };
const env = { ...process.env, ...secretEnv };
let failed = 0;
const ok = (m) => console.log(`✓ ${m}`);
const bad = (m) => {
  failed++;
  console.error(`✗ ${m}`);
};
const check = (cond, okMsg, badMsg) => (cond ? ok(okMsg) : bad(badMsg));
const docker = (args, opts = {}) => spawnSync("docker", args, { cwd: root, env, encoding: "utf8", ...opts });
const dc = (args, opts) => docker([...compose, ...args], opts);
const must = (r, what) => {
  if (r.status !== 0) {
    console.error(`${what} 실패:\n${r.stdout}\n${r.stderr}`);
    throw new Error(what);
  }
  return r;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(port, p) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { redirect: "manual" });
  return { status: res.status, headers: res.headers, text: await res.text() };
}
async function waitFor(port, p, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await get(port, p);
      if (r.status) return r;
    } catch {
      /* 아직 안 뜸 */
    }
    await sleep(1000);
  }
  throw new Error(`${p}가 응답하지 않습니다(포트 ${port}).`);
}

const web = secretEnv.VERIFY_WEB_PORT;
const devPort = String(Number(web) + 1);
try {
  console.log("이미지를 빌드합니다(처음엔 몇 분 걸립니다)…");
  must(dc(["--profile", "tools", "build"], { stdio: "inherit" }), "이미지 빌드");
  ok("이미지 3종(web·worker·migrate) 빌드");

  must(dc(["up", "-d", "--wait", "db"]), "DB 기동");
  must(dc(["--profile", "tools", "run", "--rm", "migrate"]), "마이그레이션");
  ok("빈 DB에 마이그레이션 적용(migrate 이미지)");
  // 운영과 같은 절차로 앱 역할(RLS 비우회) 프로비저닝
  must(dc(["exec", "-T", "db", "psql", "-U", "claude_nav", "-d", "claude_nav", "-v", "ON_ERROR_STOP=1", "-v", `app_password=${secretEnv.VERIFY_APP_PASSWORD}`, "-f", "/prisma-sql/roles.sql"]), "역할 프로비저닝");
  ok("앱 DB 역할 프로비저닝(prisma/sql/roles.sql)");

  must(dc(["up", "-d", "--wait", "web", "worker"]), "웹·작업자 기동");
  ok("웹·작업자 컨테이너 기동(웹은 Dockerfile HEALTHCHECK 통과)");

  // ── 웹 ──
  const h = await waitFor(web, "/healthz");
  check(h.status === 200 && JSON.parse(h.text).status === "ok", "/healthz 200 ok", `/healthz 이상: ${h.status} ${h.text}`);
  const r = await waitFor(web, "/readyz");
  const rb = JSON.parse(r.text);
  check(r.status === 200 && rb.status === "ready" && Object.values(rb.checks).every(Boolean), `/readyz ready (${Object.keys(rb.checks).join("·")})`, `/readyz 이상: ${r.status} ${r.text}`);
  check(r.headers.get("cache-control") === "no-store", "헬스체크 응답은 캐시 금지", "헬스체크 cache-control이 no-store가 아님");
  const root_ = await get(web, "/");
  check(root_.status === 307 && (root_.headers.get("location") ?? "").endsWith("/login"), "로그인 전 접근은 /login으로 리다이렉트", `로그인 전 / 응답 이상: ${root_.status} ${root_.headers.get("location")}`);
  const login = await get(web, "/login");
  check(login.status === 200, "/login 공개 페이지 200", `/login 응답 ${login.status}`);
  check(!login.headers.get("x-powered-by"), "x-powered-by 헤더 없음", "x-powered-by 헤더가 노출됨");
  for (const p of ["/assets", "/review", "/offboarding", "/masking", "/usage"]) {
    const x = await get(web, p);
    check(x.status === 307 && (x.headers.get("location") ?? "").endsWith("/login"), `${p} 세션 없이 거부`, `${p}가 세션 없이 열림: ${x.status}`);
  }
  // 검사 이름(secrets)은 괜찮다. 연결 문자열·비밀번호·역할 이름·키 모양이 없어야 한다
  check(!/postgres(ql)?:\/\/|password|claude_nav_app|DATABASE_URL|sk-|@/i.test(r.text + h.text), "헬스체크 응답에 비밀·연결 정보 없음", "헬스체크 응답에 민감한 값이 있음");

  // ── 컨테이너 속성 ──
  for (const svc of ["web", "worker"]) {
    const uid = dc(["exec", "-T", svc, "id", "-u"]).stdout.trim();
    check(uid !== "" && uid !== "0", `${svc} 비루트 실행(uid ${uid})`, `${svc}가 루트로 실행됨(uid ${uid})`);
  }
  const py = dc(["exec", "-T", "worker", "/opt/venv/bin/python", "-c", "import fitz, pptx, docx; print('parsers-ok')"]);
  check(py.stdout.includes("parsers-ok"), "작업자에 파이썬 파서 라이브러리(PDF·PPTX·DOCX)", `파서 임포트 실패: ${py.stderr.split("\n").slice(-2).join(" ")}`);
  const parsed = dc(["exec", "-T", "worker", "sh", "-c", "printf '# 제목\\n\\n본문 문단입니다.\\n' > /tmp/v.md && /opt/venv/bin/python -X utf8 scripts/ingest/parse.py /tmp/v.md --out /tmp/v.json && cat /tmp/v.json"]);
  check(/"page_count":\s*\d+/.test(parsed.stdout) && parsed.stdout.includes("본문 문단"), "작업자에서 실제 파일 파싱(md) 성공", `파싱 실패: ${parsed.stderr.slice(0, 200)}`);
  let logs = "";
  for (let i = 0; i < 15 && !logs.includes('"event":"worker.start"'); i++) {
    logs = dc(["logs", "worker"]).stdout;
    if (!logs.includes('"event":"worker.start"')) await sleep(1000);
  }
  check(logs.includes('"event":"worker.start"'), "작업자 구조화 로그(JSON) 출력", "작업자 로그에 worker.start가 없음");
  check(!/DATABASE_URL|PASSWORD/.test(logs), "작업자 로그에 연결 정보 없음", "작업자 로그에 연결 정보가 있음");

  // ── 개발용 설정을 운영 모드로 띄우면 막히는가 ──
  const net = "claude-nav-verify_default";
  const dev = docker([
    "run", "-d", "--rm", "--name", "claude-nav-verify-devcfg", "--network", net, "-p", `127.0.0.1:${devPort}:3000`,
    "-e", "NODE_ENV=production", "-e", `DATABASE_URL=postgresql://claude_nav_app:${secretEnv.VERIFY_APP_PASSWORD}@db:5432/claude_nav?schema=public`,
    "-e", "AUTH_PROVIDER=dev", "-e", "STORAGE_PROVIDER=local", "-e", "SECRETS_PROVIDER=file", "-e", "AI_PROVIDER=fake", "-e", "ALERT_PROVIDER=log",
    "claude-nav-verify-web",
  ]);
  must(dev, "개발 설정 컨테이너 기동");
  try {
    const dh = await waitFor(devPort, "/healthz");
    check(dh.status === 200, "개발 설정 컨테이너도 프로세스·DB는 살아 있음(/healthz 200)", `개발 설정 /healthz ${dh.status}`);
    const dr = await waitFor(devPort, "/readyz");
    const db = JSON.parse(dr.text);
    check(dr.status === 503 && db.status === "not_ready", "운영 모드 + 개발용 설정 → /readyz 503(트래픽 차단)", `개발 설정인데 /readyz가 ${dr.status}`);
    for (const name of ["auth", "storage", "secrets", "alerts"]) check(db.checks[name] === false, `  ${name}: 개발용 설정 거부`, `  ${name}가 개발용 설정을 받아들임`);
    check(db.checks.db === true, "  db: 정상", "  db 검사가 실패");
  } finally {
    docker(["rm", "-f", "claude-nav-verify-devcfg"]);
  }
} catch (e) {
  bad(e instanceof Error ? e.message : String(e));
} finally {
  if (keep) console.log("--keep: 컨테이너를 남깁니다. 정리: docker compose -f deploy/compose.verify.yml --profile tools down -v");
  else dc(["--profile", "tools", "down", "-v", "--remove-orphans"]);
}
console.log(failed ? `\n검증 실패 ${failed}건` : "\n컨테이너 운영 모드 검증 통과");
process.exit(failed ? 1 : 0);
